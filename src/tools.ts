import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Client } from "@notionhq/client";
import { z } from "zod";
import {
  getTitle,
  searchNotion,
  getPageBlocks,
  createPage,
  queryDatabase,
} from "./notion.js";

type McpResponse = { content: [{ type: "text"; text: string }] };

function textResponse(text: string): McpResponse {
  return { content: [{ type: "text", text }] };
}

export function registerTools(server: McpServer, notion: Client): void {
  server.tool(
    "search_notion",
    "Search Notion pages and data sources by title",
    { query: z.string().describe("Search query") },
    async ({ query }) => {
      const results = await searchNotion(notion, query);
      if (results.length === 0) {
        return textResponse("No pages or data sources found.");
      }

      const lines = results.map((item) => {
        let label = "page";
        if (item.object === "data_source") {
          label = "data source";
        }
        return `[${label}] ${item.id}  ${getTitle(item)}`;
      });

      return textResponse(lines.join("\n"));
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
    },
    async ({ database_id, filter }) => {
      const rows = await queryDatabase(
        notion,
        database_id,
        filter as Parameters<typeof queryDatabase>[2],
      );
      if (rows.length === 0) return textResponse("No rows found.");
      return textResponse(JSON.stringify(rows, null, 2));
    },
  );
}
