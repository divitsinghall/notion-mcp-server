import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Client } from "@notionhq/client";
import { z } from "zod";
import {
  searchPages,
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
    "Search Notion pages by keyword query",
    { query: z.string().describe("Search query") },
    async ({ query }) => {
      const pages = await searchPages(notion, query);
      if (pages.length === 0) return textResponse("No pages found.");

      const lines = pages.map((page) => {
        const titleProp = page.properties["title"] ?? page.properties["Name"];
        let title = "(untitled)";
        if (titleProp?.type === "title") {
          title = titleProp.title.map((t) => t.plain_text).join("");
        }
        return `${page.id}  ${title}`;
      });

      return textResponse(lines.join("\n"));
    },
  );

  server.tool(
    "get_page_content",
    "Retrieve the plain-text content of a Notion page",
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
      content: z.string().describe("Initial paragraph content"),
    },
    async ({ parent_id, title, content }) => {
      const page = await createPage(notion, parent_id, title, content);
      return textResponse(`Created page: ${page.id}`);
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
