import type { BlockObjectRequest } from "@notionhq/client";

// Limits from https://developers.notion.com/reference/request-limits
const MAX_TEXT_LENGTH = 2000;
const MAX_URL_LENGTH = 2000;
const MAX_BLOCKS_PER_REQUEST = 100;
// Notion allows 500KB per request. This leaves room for the rest of the body.
const MAX_BATCH_BYTES = 450_000;
// Notion allows 100 pieces, but 100 full pieces of 3-byte characters is 600KB.
const MAX_PIECES_PER_BLOCK = 50;

interface RichText {
  type: "text";
  text: { content: string; link?: { url: string } };
  annotations?: { bold: boolean };
}

/** Part of a line that has one style. */
interface Segment {
  text: string;
  bold: boolean;
  url?: string;
}

// Matches `code`, [text](url), ![alt](url) or **. A URL may contain one pair of
// parentheses, as many Wikipedia links do.
const INLINE = /`[^`]+`|!?\[([^[\]]+)\]\(((?:[^\s()]|\([^\s()]*\))+)\)|\*\*/g;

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
  ["c#", "c#"],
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
export function toRichText(
  text: string,
  bold = false,
  url?: string,
): RichText[] {
  const pieces: RichText[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + MAX_TEXT_LENGTH, text.length);
    const lastCode = text.charCodeAt(end - 1);
    // An emoji is two code units. Splitting between them would corrupt it.
    if (end < text.length && lastCode >= 0xd800 && lastCode <= 0xdbff) {
      end -= 1;
    }
    const piece: RichText = {
      type: "text",
      text: { content: text.slice(start, end) },
    };
    if (bold) {
      piece.annotations = { bold: true };
    }
    if (url !== undefined) {
      piece.text.link = { url };
    }
    pieces.push(piece);
    start = end;
  }
  return pieces;
}

/** One invalid URL can make Notion reject the whole page. */
function isSafeUrl(url: string): boolean {
  return (
    /^https?:\/\//i.test(url) &&
    url.length <= MAX_URL_LENGTH &&
    URL.canParse(url)
  );
}

/** Finds **bold** and [text](url). Anything else stays as typed. */
function parseInline(text: string): Segment[] {
  const segments: Segment[] = [];
  // Index of the ** segment that is waiting for a closing **.
  let openMarker = -1;
  let position = 0;

  for (const match of text.matchAll(INLINE)) {
    if (match.index > position) {
      segments.push({ text: text.slice(position, match.index), bold: false });
    }
    position = match.index + match[0].length;

    // Inline code is kept as typed, so ** and links inside it are not parsed.
    if (match[0].startsWith("`")) {
      segments.push({ text: match[0], bold: false });
      continue;
    }

    if (match[0] !== "**") {
      const [link, label, url] = match;
      if (link.startsWith("!") || !isSafeUrl(url)) {
        segments.push({ text: link, bold: false });
        continue;
      }
      // The label can be bold, but it cannot contain another link.
      for (const part of parseInline(label)) {
        segments.push({ ...part, url });
      }
      continue;
    }

    // As in Markdown, "2 ** 3 ** 4" is not bold because of the spaces.
    const canClose = /\S/.test(text.charAt(match.index - 1));
    const canOpen = /\S/.test(text.charAt(position));
    const hasContent = openMarker < segments.length - 1;
    if (openMarker !== -1 && canClose && hasContent) {
      for (const segment of segments.slice(openMarker + 1)) {
        segment.bold = true;
      }
      segments[openMarker].text = "";
      openMarker = -1;
      continue;
    }
    if (canOpen) {
      openMarker = segments.length;
    }
    segments.push({ text: "**", bold: false });
  }

  segments.push({ text: text.slice(position), bold: false });
  return segments.filter((segment) => segment.text !== "");
}

function toFormattedText(text: string): RichText[] {
  // Joining neighbours with the same style keeps the number of pieces low.
  const joined: Segment[] = [];
  for (const segment of parseInline(text)) {
    const last = joined.at(-1);
    if (last && last.bold === segment.bold && last.url === segment.url) {
      last.text += segment.text;
    } else {
      joined.push(segment);
    }
  }
  return joined.flatMap((segment) =>
    toRichText(segment.text, segment.bold, segment.url),
  );
}

/** Groups items so that no group has too many items or too many bytes. */
function groupByLimits<T>(items: T[], maxItems: number): T[][] {
  const groups: T[][] = [];
  let group: T[] = [];
  let groupBytes = 0;
  for (const item of items) {
    const bytes = Buffer.byteLength(JSON.stringify(item));
    if (
      group.length === maxItems ||
      (group.length > 0 && groupBytes + bytes > MAX_BATCH_BYTES)
    ) {
      groups.push(group);
      group = [];
      groupBytes = 0;
    }
    group.push(item);
    groupBytes += bytes;
  }
  if (group.length > 0) {
    groups.push(group);
  }
  return groups;
}

/** Splits very long text so that each group fits in one block. */
function toBlockTexts(pieces: RichText[]): RichText[][] {
  // The byte limit matters for links, which repeat the URL on every piece.
  return groupByLimits(pieces, MAX_PIECES_PER_BLOCK);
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
 * Converts basic Markdown to Notion blocks. Nested lists become flat lists.
 * Bold and links are the only inline styles.
 */
export function markdownToBlocks(markdown: string): BlockObjectRequest[] {
  const blocks: BlockObjectRequest[] = [];
  // Consecutive paragraph or quote lines are collected into one block.
  let openType: "paragraph" | "quote" = "paragraph";
  let openLines: string[] = [];

  function addText(type: TextBlockType, text: string): void {
    for (const richText of toBlockTexts(toFormattedText(text))) {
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
      for (const richText of toBlockTexts(toRichText(codeLines.join("\n")))) {
        blocks.push({ type: "code", code: { rich_text: richText, language } });
      }
      continue;
    }

    if (line.trim() === "") {
      closeOpenBlock();
      continue;
    }

    if (line.trim() === "---") {
      closeOpenBlock();
      blocks.push({ type: "divider", divider: {} });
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
      for (const richText of toBlockTexts(toFormattedText(toDo[2]))) {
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
  return groupByLimits(blocks, MAX_BLOCKS_PER_REQUEST);
}
