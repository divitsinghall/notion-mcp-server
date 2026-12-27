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

async function renderTable(
  notion: Client,
  table: TableBlockObjectResponse,
): Promise<string[]> {
  const rows = await collectPaginatedAPI(notion.blocks.children.list, {
    block_id: table.id,
  });
  const lines: string[] = [];
  for (const row of rows) {
    if (!isFullBlock(row) || row.type !== "table_row") {
      continue;
    }
    lines.push(tableRowToText(row));
    if (lines.length === 1 && table.table.has_column_header) {
      const dashes = row.table_row.cells.map(() => "---");
      lines.push(`| ${dashes.join(" | ")} |`);
    }
  }
  return lines;
}

/** Renders the children of a page or block, one string per block. */
async function renderChildren(
  notion: Client,
  parentId: string,
  depth: number,
): Promise<string[]> {
  const blocks = await collectPaginatedAPI(notion.blocks.children.list, {
    block_id: parentId,
  });

  const lines: string[] = [];
  let listNumber = 0;

  for (const block of blocks) {
    if (!isFullBlock(block)) {
      lines.push(indent("[Unsupported block: no access]", depth));
      continue;
    }

    if (block.type === "table") {
      const rows = await renderTable(notion, block);
      lines.push(...rows.map((row) => indent(row, depth)));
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
      lines.push(indent(text, depth));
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
      lines.push(...(await renderChildren(notion, block.id, childDepth)));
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

/** Returns the content of a page as Markdown-like text. */
export async function getPageBlocks(
  notion: Client,
  pageId: string,
): Promise<string> {
  const lines = await renderChildren(notion, pageId, 0);
  return lines.join("\n");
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
