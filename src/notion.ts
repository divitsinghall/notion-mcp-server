import {
  APIErrorCode,
  Client,
  collectPaginatedAPI,
  isFullBlock,
  isFullDatabase,
  isFullPageOrDataSource,
  isNotionClientError,
} from "@notionhq/client";
import type {
  DataSourceObjectResponse,
  PageObjectResponse,
  BlockObjectResponse,
  PartialBlockObjectResponse,
  GetDatabaseResponse,
  GetPageResponse,
  QueryDataSourceParameters,
  QueryDataSourceResponse,
  RichTextItemResponse,
} from "@notionhq/client";
import { markdownToBlocks, splitIntoBatches, toRichText } from "./markdown.js";

export function createNotionClient(apiKey: string): Client {
  // Pinned because a newer version can change request and response shapes.
  return new Client({ auth: apiKey, notionVersion: "2025-09-03" });
}

export type AnyBlock = BlockObjectResponse | PartialBlockObjectResponse;

/** Filter shape accepted by the Notion dataSources.query API. */
export type NotionFilter = QueryDataSourceParameters["filter"];

/** A single result row returned from a database/data-source query. */
export type QueryRow = QueryDataSourceResponse["results"][number];

export type SearchResult = PageObjectResponse | DataSourceObjectResponse;

/** Extracts plain text from a Notion rich_text array. */
function richTextToPlain(richText: RichTextItemResponse[]): string {
  return richText.map((rt) => rt.plain_text).join("");
}

export function getTitle(item: SearchResult): string {
  if (item.object === "data_source") {
    return richTextToPlain(item.title) || "(untitled)";
  }
  // The title property can have any name, so find it by type.
  for (const property of Object.values(item.properties)) {
    if (property.type === "title" && property.title.length > 0) {
      return richTextToPlain(property.title);
    }
  }
  return "(untitled)";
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
      if (block.to_do.checked) {
        return `[x] ${richTextToPlain(block.to_do.rich_text)}`;
      }
      return `[ ] ${richTextToPlain(block.to_do.rich_text)}`;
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
async function fetchBlocksRecursive(
  notion: Client,
  blockId: string,
): Promise<string[]> {
  const blocks = await collectPaginatedAPI(notion.blocks.children.list, {
    block_id: blockId,
  });

  const lines: string[] = [];

  for (const block of blocks) {
    if (!isFullBlock(block)) continue;

    const text = blockToText(block);
    if (text) lines.push(text);

    if (block.has_children) {
      const childLines = await fetchBlocksRecursive(notion, block.id);
      lines.push(...childLines);
    }
  }

  return lines;
}

/**
 * Searches pages and data sources by title.
 * Handles pagination automatically.
 */
export async function searchNotion(
  notion: Client,
  query: string,
): Promise<SearchResult[]> {
  const results = await collectPaginatedAPI(notion.search, {
    query,
    sort: { direction: "descending", timestamp: "last_edited_time" },
  });
  return results.filter(isFullPageOrDataSource);
}

/**
 * Fetches a page along with all its properties.
 */
export async function getPage(
  notion: Client,
  pageId: string,
): Promise<GetPageResponse> {
  return await notion.pages.retrieve({ page_id: pageId });
}

/**
 * Recursively fetches all block content from a page and returns it as
 * newline-separated plain text.
 */
export async function getPageBlocks(
  notion: Client,
  pageId: string,
): Promise<string> {
  const lines = await fetchBlocksRecursive(notion, pageId);
  return lines.filter(Boolean).join("\n");
}

/**
 * Creates a page from Markdown content and returns its ID. Content that does
 * not fit in the first request is appended in batches.
 */
export async function createPage(
  notion: Client,
  parentId: string,
  title: string,
  content: string,
): Promise<string> {
  const blocks = markdownToBlocks(content);
  const [firstBatch = [], ...laterBatches] = splitIntoBatches(blocks);

  const page = await notion.pages.create({
    parent: { page_id: parentId },
    properties: { title: { title: toRichText(title) } },
    children: firstBatch,
  });

  let written = firstBatch.length;
  for (const batch of laterBatches) {
    try {
      await notion.blocks.children.append({
        block_id: page.id,
        children: batch,
      });
    } catch (error) {
      let reason = String(error);
      if (error instanceof Error) {
        reason = error.message;
      }
      throw new Error(
        `Page ${page.id} was created but is incomplete: ${written} of ${blocks.length} blocks were confirmed. Do not create it again. Tell the user the rest is missing. Reason: ${reason}`,
      );
    }
    written += batch.length;
  }

  return page.id;
}

/**
 * Returns the data source ID to query. A database and its data sources have
 * different IDs, and only the data source can be queried.
 */
async function findDataSourceId(notion: Client, id: string): Promise<string> {
  let database: GetDatabaseResponse;
  try {
    database = await notion.databases.retrieve({ database_id: id });
  } catch (error) {
    // The ID may already be a data source ID, which this endpoint rejects.
    if (
      isNotionClientError(error) &&
      (error.code === APIErrorCode.ObjectNotFound ||
        error.code === APIErrorCode.ValidationError)
    ) {
      return id;
    }
    throw error;
  }

  if (!isFullDatabase(database) || database.data_sources.length === 0) {
    throw new Error(
      `Database ${id} has no data source this integration can read. If it is a linked view, use the original database and share that with the integration.`,
    );
  }
  if (database.data_sources.length > 1) {
    const options = database.data_sources.map(
      (source) => `- ${source.name}: ${source.id}`,
    );
    throw new Error(
      `Database ${id} has more than one data source. Call query_database again with one of these IDs as database_id:\n${options.join("\n")}`,
    );
  }
  return database.data_sources[0].id;
}

/**
 * Queries a database with an optional filter and returns all matching rows.
 * Accepts a database ID or a data source ID.
 */
export async function queryDatabase(
  notion: Client,
  databaseId: string,
  filter?: NotionFilter,
): Promise<QueryRow[]> {
  const dataSourceId = await findDataSourceId(notion, databaseId);
  return await collectPaginatedAPI(notion.dataSources.query, {
    data_source_id: dataSourceId,
    ...(filter !== undefined && { filter }),
  });
}
