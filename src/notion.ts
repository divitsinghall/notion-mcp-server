import {
  Client,
  collectPaginatedAPI,
  isFullBlock,
  isFullPage,
} from "@notionhq/client";
import type {
  PageObjectResponse,
  PartialPageObjectResponse,
  BlockObjectResponse,
  PartialBlockObjectResponse,
  GetPageResponse,
  CreatePageResponse,
  QueryDataSourceParameters,
  QueryDataSourceResponse,
  RichTextItemResponse,
} from "@notionhq/client";

if (!process.env.NOTION_API_KEY) {
  throw new Error("NOTION_API_KEY environment variable is required");
}

const notion = new Client({ auth: process.env.NOTION_API_KEY });

// ─── Types ────────────────────────────────────────────────────────────────────

export type AnyBlock = BlockObjectResponse | PartialBlockObjectResponse;

/** Filter shape accepted by the Notion dataSources.query API. */
export type NotionFilter = QueryDataSourceParameters["filter"];

/** A single result row returned from a database/data-source query. */
export type QueryRow =
  QueryDataSourceResponse["results"][number];

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Extracts plain text from a Notion rich_text array. */
function richTextToPlain(richText: RichTextItemResponse[]): string {
  return richText.map((rt) => rt.plain_text).join("");
}

/**
 * Converts a single full BlockObjectResponse to a plain-text line.
 * Returns an empty string for structural/unsupported block types.
 */
function blockToText(block: BlockObjectResponse): string {
  switch (block.type) {
    case "paragraph":
      return richTextToPlain(block.paragraph.rich_text);
    case "heading_1":
      return `# ${richTextToPlain(block.heading_1.rich_text)}`;
    case "heading_2":
      return `## ${richTextToPlain(block.heading_2.rich_text)}`;
    case "heading_3":
      return `### ${richTextToPlain(block.heading_3.rich_text)}`;
    case "bulleted_list_item":
      return `• ${richTextToPlain(block.bulleted_list_item.rich_text)}`;
    case "numbered_list_item":
      return `1. ${richTextToPlain(block.numbered_list_item.rich_text)}`;
    case "to_do":
      return `[${block.to_do.checked ? "x" : " "}] ${richTextToPlain(block.to_do.rich_text)}`;
    case "toggle":
      return richTextToPlain(block.toggle.rich_text);
    case "quote":
      return `> ${richTextToPlain(block.quote.rich_text)}`;
    case "callout":
      return richTextToPlain(block.callout.rich_text);
    case "code":
      return `\`\`\`${block.code.language}\n${richTextToPlain(block.code.rich_text)}\n\`\`\``;
    case "child_page":
      return `[Page: ${block.child_page.title}]`;
    case "child_database":
      return `[Database: ${block.child_database.title}]`;
    case "divider":
      return "---";
    default:
      return "";
  }
}

/** Recursively fetches all block children and accumulates plain-text lines. */
async function fetchBlocksRecursive(blockId: string): Promise<string[]> {
  const blocks = await collectPaginatedAPI(notion.blocks.children.list, {
    block_id: blockId,
  });

  const lines: string[] = [];

  for (const block of blocks) {
    if (!isFullBlock(block)) continue;

    const text = blockToText(block);
    if (text) lines.push(text);

    if (block.has_children) {
      const childLines = await fetchBlocksRecursive(block.id);
      lines.push(...childLines);
    }
  }

  return lines;
}

// ─── Exported functions ───────────────────────────────────────────────────────

/**
 * Searches all pages in the workspace matching the given query.
 * Handles pagination automatically.
 */
export async function searchPages(
  query: string
): Promise<PageObjectResponse[]> {
  const results = await collectPaginatedAPI(notion.search, {
    query,
    filter: { value: "page", property: "object" },
    sort: { direction: "descending", timestamp: "last_edited_time" },
  });
  return results.filter(isFullPage);
}

/**
 * Fetches a page along with all its properties.
 */
export async function getPage(pageId: string): Promise<GetPageResponse> {
  return await notion.pages.retrieve({ page_id: pageId });
}

/**
 * Recursively fetches all block content from a page and returns it as
 * newline-separated plain text.
 */
export async function getPageBlocks(pageId: string): Promise<string> {
  const lines = await fetchBlocksRecursive(pageId);
  return lines.filter(Boolean).join("\n");
}

/**
 * Creates a new page under a parent page with a title and optional paragraph
 * content. Returns the full Notion API response.
 */
export async function createPage(
  parentId: string,
  title: string,
  content: string
): Promise<CreatePageResponse> {
  return await notion.pages.create({
    parent: { page_id: parentId },
    properties: {
      title: {
        title: [{ type: "text", text: { content: title } }],
      },
    },
    children: content
      ? [
          {
            object: "block" as const,
            type: "paragraph" as const,
            paragraph: {
              rich_text: [{ type: "text" as const, text: { content } }],
            },
          },
        ]
      : [],
  });
}

/**
 * Queries a Notion database (data source in SDK v5+) with an optional filter.
 * Handles pagination and returns all matching rows.
 *
 * @param databaseId - The Notion database / data-source ID.
 * @param filter     - Optional structured filter object (same shape as the
 *                     Notion API filter parameter).
 */
export async function queryDatabase(
  databaseId: string,
  filter?: NotionFilter
): Promise<QueryRow[]> {
  return await collectPaginatedAPI(notion.dataSources.query, {
    data_source_id: databaseId,
    ...(filter !== undefined && { filter }),
  });
}
