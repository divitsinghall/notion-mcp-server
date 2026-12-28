import {
  APIErrorCode,
  Client,
  isFullBlock,
  isFullDatabase,
  isFullPageOrDataSource,
  isNotionClientError,
  iteratePaginatedAPI,
} from "@notionhq/client";
import type {
  DataSourceObjectResponse,
  PageObjectResponse,
  GetDatabaseResponse,
  GetPageResponse,
  QueryDataSourceParameters,
  QueryDataSourceResponse,
  TableBlockObjectResponse,
} from "@notionhq/client";
import {
  blockToText,
  indent,
  richTextToPlain,
  tableRowToText,
} from "./render.js";
import { markdownToBlocks, splitIntoBatches, toRichText } from "./markdown.js";

export function createNotionClient(apiKey: string): Client {
  // Pinned because a newer version can change request and response shapes.
  return new Client({ auth: apiKey, notionVersion: "2025-09-03" });
}

/** Filter shape accepted by the Notion dataSources.query API. */
export type NotionFilter = QueryDataSourceParameters["filter"];

/** A single result row returned from a database/data-source query. */
export type QueryRow = QueryDataSourceResponse["results"][number];

export type SearchResult = PageObjectResponse | DataSourceObjectResponse;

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

// About 12,000 tokens, so one page cannot fill the model's context.
const MAX_PAGE_LENGTH = 50_000;

/** Lines collected so far, with a running length to know when to stop. */
interface PageText {
  lines: string[];
  length: number;
}

function addLine(page: PageText, line: string): void {
  page.lines.push(line);
  page.length += line.length + 1;
}

async function renderTable(
  notion: Client,
  table: TableBlockObjectResponse,
  depth: number,
  page: PageText,
): Promise<void> {
  const rows = iteratePaginatedAPI(notion.blocks.children.list, {
    block_id: table.id,
  });
  let isFirstRow = true;
  for await (const row of rows) {
    if (page.length > MAX_PAGE_LENGTH) {
      return;
    }
    if (!isFullBlock(row) || row.type !== "table_row") {
      continue;
    }
    addLine(page, indent(tableRowToText(row), depth));
    if (isFirstRow && table.table.has_column_header) {
      const dashes = row.table_row.cells.map(() => "---");
      addLine(page, indent(`| ${dashes.join(" | ")} |`, depth));
    }
    isFirstRow = false;
  }
}

/** Adds the children of a page or block to `page`, one line per block. */
async function renderChildren(
  notion: Client,
  parentId: string,
  depth: number,
  page: PageText,
): Promise<void> {
  // This iterator fetches 100 blocks at a time, so returning early saves calls.
  const blocks = iteratePaginatedAPI(notion.blocks.children.list, {
    block_id: parentId,
  });
  let listNumber = 0;

  for await (const block of blocks) {
    if (page.length > MAX_PAGE_LENGTH) {
      return;
    }

    if (!isFullBlock(block)) {
      addLine(page, indent("[Unsupported block: no access]", depth));
      continue;
    }

    if (block.type === "table") {
      await renderTable(notion, block, depth, page);
      listNumber = 0;
      continue;
    }

    if (block.type !== "numbered_list_item") {
      listNumber = 0;
    } else if (listNumber === 0) {
      listNumber = block.numbered_list_item.list_start_index ?? 1;
    } else {
      listNumber += 1;
    }

    const text = blockToText(block, listNumber);
    if (text !== "") {
      addLine(page, indent(text, depth));
    }

    // A child page has its own ID and can be read with a separate call.
    const isSeparatePage =
      block.type === "child_page" || block.type === "child_database";
    if (block.has_children && !isSeparatePage) {
      let childDepth = depth + 1;
      if (
        block.type === "column_list" ||
        block.type === "column" ||
        block.type === "synced_block"
      ) {
        childDepth = depth;
      }
      await renderChildren(notion, block.id, childDepth, page);
    }
  }
}

export interface PageOptions {
  limit: number;
  cursor?: string;
}

/** Searches pages and data sources by title, one page of results at a time. */
export async function searchNotion(
  notion: Client,
  query: string,
  options: PageOptions,
): Promise<{ results: SearchResult[]; nextCursor: string | null }> {
  const response = await notion.search({
    query,
    sort: { direction: "descending", timestamp: "last_edited_time" },
    page_size: options.limit,
    start_cursor: options.cursor,
  });
  return {
    results: response.results.filter(isFullPageOrDataSource),
    nextCursor: response.next_cursor,
  };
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

/** Returns the content of a page as Markdown-like text. */
export async function getPageBlocks(
  notion: Client,
  pageId: string,
): Promise<string> {
  const page: PageText = { lines: [], length: 0 };
  await renderChildren(notion, pageId, 0, page);
  const text = page.lines.join("\n");
  if (text.length > MAX_PAGE_LENGTH) {
    return `${text.slice(0, MAX_PAGE_LENGTH)}\n[Truncated: this page is longer than ${MAX_PAGE_LENGTH} characters. The rest is not shown and this tool cannot return it.]`;
  }
  return text;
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
      let reason = "unknown";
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
 * Adds the property names and types to a filter error, so the model can fix
 * the filter. Returns the original error if the schema cannot be read.
 */
async function explainFilterError(
  notion: Client,
  dataSourceId: string,
  error: Error,
): Promise<Error> {
  try {
    const source = await notion.dataSources.retrieve({
      data_source_id: dataSourceId,
    });
    const properties = Object.entries(source.properties).map(
      ([name, property]) => `- ${name} (${property.type})`,
    );
    return new Error(
      `Notion rejected the filter. Notion said: ${error.message}\nFix the filter using these properties and types:\n${properties.join("\n")}`,
    );
  } catch {
    return error;
  }
}

/**
 * Queries a database with an optional filter, one page of results at a time.
 * Accepts a database ID or a data source ID.
 */
export async function queryDatabase(
  notion: Client,
  databaseId: string,
  filter: NotionFilter,
  options: PageOptions,
): Promise<{ rows: QueryRow[]; nextCursor: string | null }> {
  const dataSourceId = await findDataSourceId(notion, databaseId);
  try {
    const response = await notion.dataSources.query({
      data_source_id: dataSourceId,
      filter,
      page_size: options.limit,
      start_cursor: options.cursor,
    });
    return { rows: response.results, nextCursor: response.next_cursor };
  } catch (error) {
    if (
      filter !== undefined &&
      isNotionClientError(error) &&
      error.code === APIErrorCode.ValidationError
    ) {
      throw await explainFilterError(notion, dataSourceId, error);
    }
    throw error;
  }
}
