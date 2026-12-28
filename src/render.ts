import type {
  BlockObjectResponse,
  RichTextItemResponse,
  TableRowBlockObjectResponse,
} from "@notionhq/client";

export function richTextToPlain(richText: RichTextItemResponse[]): string {
  return richText.map((item) => item.plain_text).join("");
}

/** Keeps links and bold text as Markdown. Other styling is dropped. */
export function richTextToMarkdown(richText: RichTextItemResponse[]): string {
  let result = "";
  for (const item of richText) {
    const text = item.plain_text.trim();
    if (text === "") {
      result += item.plain_text;
      continue;
    }
    let styled = text;
    if (item.annotations.bold) {
      styled = `**${styled}**`;
    }
    if (item.href) {
      styled = `[${styled}](${item.href})`;
    }
    // Markdown needs the spaces outside the markers.
    const start = item.plain_text.indexOf(text);
    const before = item.plain_text.slice(0, start);
    const after = item.plain_text.slice(start + text.length);
    result += before + styled + after;
  }
  return result;
}

export function indent(text: string, depth: number): string {
  const spaces = "  ".repeat(depth);
  return text
    .split("\n")
    .map((line) => spaces + line)
    .join("\n");
}

/** `listNumber` is only used for numbered list items. */
export function blockToText(
  block: BlockObjectResponse,
  listNumber: number,
): string {
  switch (block.type) {
    case "paragraph":
      return richTextToMarkdown(block.paragraph.rich_text);
    case "heading_1":
      return `# ${richTextToMarkdown(block.heading_1.rich_text)}`;
    case "heading_2":
      return `## ${richTextToMarkdown(block.heading_2.rich_text)}`;
    case "heading_3":
      return `### ${richTextToMarkdown(block.heading_3.rich_text)}`;
    case "heading_4":
      return `#### ${richTextToMarkdown(block.heading_4.rich_text)}`;
    case "bulleted_list_item":
      return `• ${richTextToMarkdown(block.bulleted_list_item.rich_text)}`;
    case "numbered_list_item":
      return `${listNumber}. ${richTextToMarkdown(block.numbered_list_item.rich_text)}`;
    case "to_do":
      if (block.to_do.checked) {
        return `[x] ${richTextToMarkdown(block.to_do.rich_text)}`;
      }
      return `[ ] ${richTextToMarkdown(block.to_do.rich_text)}`;
    case "toggle":
      return richTextToMarkdown(block.toggle.rich_text);
    case "quote":
      return `> ${richTextToMarkdown(block.quote.rich_text)}`;
    case "callout":
      return richTextToMarkdown(block.callout.rich_text);
    case "code":
      return `\`\`\`${block.code.language}\n${richTextToPlain(block.code.rich_text)}\n\`\`\``;
    case "child_page":
      return `[Page: ${block.child_page.title} (${block.id})]`;
    case "child_database":
      return `[Database: ${block.child_database.title} (${block.id})]`;
    case "divider":
      return "---";
    // These only group other blocks, so only their children are printed.
    case "column_list":
    case "column":
    case "synced_block":
      return "";
    default:
      return `[Unsupported block: ${block.type}]`;
  }
}

export function tableRowToText(row: TableRowBlockObjectResponse): string {
  const cells = row.table_row.cells.map((cell) =>
    richTextToMarkdown(cell).replaceAll("|", "\\|").replaceAll("\n", " "),
  );
  return `| ${cells.join(" | ")} |`;
}
