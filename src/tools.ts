import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Client } from "@notionhq/client";
import { z } from "zod";
import {
  getTitle,
  searchNotion,
  getPageBlocks,
  createPage,
  queryDatabase,
  type NotionFilter,
} from "./notion.js";
import { rowToText } from "./properties.js";

type McpResponse = { content: [{ type: "text"; text: string }] };

function textResponse(text: string): McpResponse {
  return { content: [{ type: "text", text }] };
}

const limitSchema = z
  .number()
  .int()
  .min(1)
  .max(100)
  .default(20)
  .describe("Maximum number of results to return, from 1 to 100");

const cursorSchema = z
  .string()
  .optional()
  .describe("Next cursor from the previous call, to get more results");

function addCursor(text: string, nextCursor: string | null): string {
  if (nextCursor === null) {
    return text;
  }
  return `${text}\n\nNext cursor: ${nextCursor}\nThere are more results. To get them, repeat the call with this cursor.`;
}

export function registerTools(server: McpServer, notion: Client): void {
  server.tool(
    "search_notion",
    "Search Notion pages and data sources by title",
    {
      query: z.string().describe("Search query"),
      limit: limitSchema,
      cursor: cursorSchema,
    },
    async ({ query, limit, cursor }) => {
      const { results, nextCursor } = await searchNotion(notion, query, {
        limit,
        cursor,
      });
      if (results.length === 0) {
        return textResponse(
          addCursor("No pages or data sources found.", nextCursor),
        );
      }

      const lines = results.map((item) => {
        let label = "page";
        if (item.object === "data_source") {
          label = "data source";
        }
        return `[${label}] ${item.id}  ${getTitle(item)}`;
      });

      return textResponse(addCursor(lines.join("\n"), nextCursor));
    },
  );

  server.tool(
    "get_page_content",
    "Retrieve the content of a Notion page as Markdown-like text. Child pages are listed with their IDs, not expanded.",
    { page_id: z.string().describe("Notion page ID") },
    async ({ page_id }) => {
      const content = await getPageBlocks(notion, page_id);
      return textResponse(content || "(empty page)");
    },
  );

  server.tool(
    "create_page",
    "Create a new Notion page under a parent page",
    {
      parent_id: z.string().describe("Parent page ID"),
      title: z.string().describe("Page title"),
      content: z
        .string()
        .describe(
          "Page content in basic Markdown: headings, bullets, numbered lists, to-dos, quotes, code blocks and paragraphs. Nested lists are flattened. Tables, links and bold are kept as typed.",
        ),
    },
    async ({ parent_id, title, content }) => {
      const pageId = await createPage(notion, parent_id, title, content);
      return textResponse(`Created page: ${pageId}`);
    },
  );

  server.tool(
    "query_database",
    "Query a Notion database with an optional filter",
    {
      database_id: z.string().describe("Notion database ID or data source ID"),
      filter: z
        .record(z.unknown())
        .optional()
        .describe("Optional Notion filter object"),
      limit: limitSchema,
      cursor: cursorSchema,
    },
    async ({ database_id, filter, limit, cursor }) => {
      const { rows, nextCursor } = await queryDatabase(
        notion,
        database_id,
        filter as NotionFilter,
        { limit, cursor },
      );
      if (rows.length === 0) {
        return textResponse(addCursor("No rows found.", nextCursor));
      }
      const text = rows.map(rowToText).join("\n\n");
      return textResponse(addCursor(text, nextCursor));
    },
  );
}
