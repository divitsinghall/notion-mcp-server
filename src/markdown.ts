import type { BlockObjectRequest } from "@notionhq/client";

// Limits from https://developers.notion.com/reference/request-limits
const MAX_TEXT_LENGTH = 2000;
const MAX_BLOCKS_PER_REQUEST = 100;
// Notion allows 500KB per request. This leaves room for the rest of the body.
const MAX_BATCH_BYTES = 450_000;
// Notion allows 100 pieces, but 100 full pieces of 3-byte characters is 600KB.
const MAX_PIECES_PER_BLOCK = 50;

type RichText = { type: "text"; text: { content: string } };
type TextBlockType =
  | "paragraph"
  | "heading_1"
  | "heading_2"
  | "heading_3"
  | "bulleted_list_item"
  | "numbered_list_item"
  | "quote";
type CodeBlock = Extract<BlockObjectRequest, { code: unknown }>;
type Language = CodeBlock["code"]["language"];

// Notion rejects unknown language names, so anything else becomes plain text.
const LANGUAGES = new Map<string, Language>([
  ["bash", "bash"],
  ["c", "c"],
  ["c++", "c++"],
  ["cpp", "c++"],
  ["cs", "c#"],
  ["csharp", "c#"],
  ["css", "css"],
  ["diff", "diff"],
  ["dockerfile", "docker"],
  ["go", "go"],
  ["graphql", "graphql"],
  ["html", "html"],
  ["java", "java"],
  ["javascript", "javascript"],
  ["js", "javascript"],
  ["json", "json"],
  ["jsx", "javascript"],
  ["kotlin", "kotlin"],
  ["markdown", "markdown"],
  ["md", "markdown"],
  ["mermaid", "mermaid"],
  ["php", "php"],
  ["py", "python"],
  ["python", "python"],
  ["r", "r"],
  ["rb", "ruby"],
  ["ruby", "ruby"],
  ["rs", "rust"],
  ["rust", "rust"],
  ["sh", "shell"],
  ["shell", "shell"],
  ["sql", "sql"],
  ["swift", "swift"],
  ["toml", "toml"],
  ["ts", "typescript"],
  ["tsx", "typescript"],
  ["typescript", "typescript"],
  ["xml", "xml"],
  ["yaml", "yaml"],
  ["yml", "yaml"],
]);

/** Splits text into pieces that fit Notion's limit for one text object. */
export function toRichText(text: string): RichText[] {
  const pieces: RichText[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + MAX_TEXT_LENGTH, text.length);
    const lastCode = text.charCodeAt(end - 1);
    // An emoji is two code units. Splitting between them would corrupt it.
    if (end < text.length && lastCode >= 0xd800 && lastCode <= 0xdbff) {
      end -= 1;
    }
    pieces.push({ type: "text", text: { content: text.slice(start, end) } });
    start = end;
  }
  return pieces;
}

/** Splits very long text so that each group fits in one block. */
function toBlockTexts(text: string): RichText[][] {
  const pieces = toRichText(text);
  const groups: RichText[][] = [];
  for (let i = 0; i < pieces.length; i += MAX_PIECES_PER_BLOCK) {
    groups.push(pieces.slice(i, i + MAX_PIECES_PER_BLOCK));
  }
  return groups;
}

function textBlock(
  type: TextBlockType,
  richText: RichText[],
): BlockObjectRequest {
  const content = { rich_text: richText };
  switch (type) {
    case "paragraph":
      return { type, paragraph: content };
    case "heading_1":
      return { type, heading_1: content };
    case "heading_2":
      return { type, heading_2: content };
    case "heading_3":
      return { type, heading_3: content };
    case "bulleted_list_item":
      return { type, bulleted_list_item: content };
    case "numbered_list_item":
      return { type, numbered_list_item: content };
    case "quote":
      return { type, quote: content };
  }
}

/**
 * Converts basic Markdown to Notion blocks. Nested lists become flat lists,
 * and inline formatting such as bold stays as typed.
 */
export function markdownToBlocks(markdown: string): BlockObjectRequest[] {
  const blocks: BlockObjectRequest[] = [];
  // Consecutive paragraph or quote lines are collected into one block.
  let openType: "paragraph" | "quote" = "paragraph";
  let openLines: string[] = [];

  function addText(type: TextBlockType, text: string): void {
    for (const richText of toBlockTexts(text)) {
      blocks.push(textBlock(type, richText));
    }
  }

  function closeOpenBlock(): void {
    if (openLines.length > 0) {
      addText(openType, openLines.join("\n"));
      openLines = [];
    }
  }

  function addToOpenBlock(type: "paragraph" | "quote", line: string): void {
    if (openType !== type) {
      closeOpenBlock();
      openType = type;
    }
    openLines.push(line);
  }

  const lines = markdown.split(/\r?\n/);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    i += 1;

    const fence = line.match(/^\s*```\s*([^\s`]*)[^`]*$/);
    if (fence) {
      closeOpenBlock();
      const codeLines: string[] = [];
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
        codeLines.push(lines[i]);
        i += 1;
      }
      // Skip the closing fence.
      i += 1;
      const language = LANGUAGES.get(fence[1].toLowerCase()) ?? "plain text";
      for (const richText of toBlockTexts(codeLines.join("\n"))) {
        blocks.push({ type: "code", code: { rich_text: richText, language } });
      }
      continue;
    }

    if (line.trim() === "") {
      closeOpenBlock();
      continue;
    }

    const quote = line.match(/^\s*>\s?(.*)$/);
    if (quote) {
      addToOpenBlock("quote", quote[1]);
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      closeOpenBlock();
      if (heading[1].length === 1) {
        addText("heading_1", heading[2]);
      } else if (heading[1].length === 2) {
        addText("heading_2", heading[2]);
      } else {
        addText("heading_3", heading[2]);
      }
      continue;
    }

    const toDo = line.match(/^\s*[-*+]\s+\[([ xX])\]\s+(.+)$/);
    if (toDo) {
      closeOpenBlock();
      const checked = toDo[1] !== " ";
      for (const richText of toBlockTexts(toDo[2])) {
        blocks.push({ type: "to_do", to_do: { rich_text: richText, checked } });
      }
      continue;
    }

    const bullet = line.match(/^\s*[-*+]\s+(.+)$/);
    if (bullet) {
      closeOpenBlock();
      addText("bulleted_list_item", bullet[1]);
      continue;
    }

    const numbered = line.match(/^\s*\d+[.)]\s+(.+)$/);
    if (numbered) {
      closeOpenBlock();
      addText("numbered_list_item", numbered[1]);
      continue;
    }

    addToOpenBlock("paragraph", line);
  }
  closeOpenBlock();

  return blocks;
}

/** Groups blocks so that each group fits in one Notion request. */
export function splitIntoBatches(
  blocks: BlockObjectRequest[],
): BlockObjectRequest[][] {
  const batches: BlockObjectRequest[][] = [];
  let batch: BlockObjectRequest[] = [];
  let batchBytes = 0;
  for (const block of blocks) {
    const bytes = Buffer.byteLength(JSON.stringify(block));
    if (
      batch.length === MAX_BLOCKS_PER_REQUEST ||
      (batch.length > 0 && batchBytes + bytes > MAX_BATCH_BYTES)
    ) {
      batches.push(batch);
      batch = [];
      batchBytes = 0;
    }
    batch.push(block);
    batchBytes += bytes;
  }
  if (batch.length > 0) {
    batches.push(batch);
  }
  return batches;
}
