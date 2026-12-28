import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { Client } from "@notionhq/client";
import { z } from "zod";
import { checkId, describeError } from "./errors.js";
import {
  getTitle,
  searchNotion,
  getPageBlocks,
  createPage,
  queryDatabase,
  type NotionFilter,
} from "./notion.js";
import { rowToText } from "./properties.js";

/** Runs a tool and reports any failure in words the model can act on. */
async function runTool(action: () => Promise<string>): Promise<CallToolResult> {
  try {
    return { content: [{ type: "text", text: await action() }] };
  } catch (error) {
    return {
      content: [{ type: "text", text: describeError(error) }],
      isError: true,
    };
  }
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
  server.registerTool(
    "search_notion",
    {
      description:
        "Search Notion by title. Use this first when you have a name but no ID. Each result is labelled [page] or [data source]: read a page with get_page_content, and query a data source with query_database. It does not search the text inside pages.",
      inputSchema: {
        query: z.string().describe("Words from the title"),
        limit: limitSchema,
        cursor: cursorSchema,
      },
      annotations: { readOnlyHint: true },
    },
    async ({ query, limit, cursor }) =>
      runTool(async () => {
        const { results, nextCursor } = await searchNotion(notion, query, {
          limit,
          cursor,
        });
        if (results.length === 0) {
          return addCursor("No pages or data sources found.", nextCursor);
        }

        const lines = results.map((item) => {
          let label = "page";
          if (item.object === "data_source") {
            label = "data source";
          }
          return `[${label}] ${item.id}  ${getTitle(item)}`;
        });

        return addCursor(lines.join("\n"), nextCursor);
      }),
  );

  server.registerTool(
    "get_page_content",
    {
      description:
        "Read the content of one Notion page as Markdown-like text. Use this when you have a page ID and need what the page says. Child pages and databases are listed with their IDs, not expanded. It does not return the page's properties.",
      inputSchema: { page_id: z.string().describe("Notion page ID") },
      annotations: { readOnlyHint: true },
    },
    async ({ page_id }) =>
      runTool(async () => {
        checkId(page_id);
        const content = await getPageBlocks(notion, page_id);
        return content || "(empty page)";
      }),
  );

  server.registerTool(
    "create_page",
    {
      description:
        "Create a Notion page under an existing page. Use this only when the user asks for a new page. It cannot edit an existing page or add a row to a database. If the parent is unclear, find it with search_notion or ask the user.",
      inputSchema: {
        parent_id: z.string().describe("Parent page ID"),
        title: z.string().describe("Page title"),
        content: z
          .string()
          .describe(
            "Page content in basic Markdown: headings, bullets, numbered lists, to-dos, quotes, code blocks, --- dividers and paragraphs, with **bold** and [text](url) links. Links must start with http or https. Nested lists are flattened. Tables and other inline styles are kept as typed.",
          ),
      },
    },
    async ({ parent_id, title, content }) =>
      runTool(async () => {
        checkId(parent_id);
        const pageId = await createPage(notion, parent_id, title, content);
        return `Created page: ${pageId}`;
      }),
  );

  server.registerTool(
    "query_database",
    {
      description:
        "List the rows of a Notion database with their property values. Use this for questions about a database, such as which tasks are done. Pass a filter to narrow the rows. If you do not know the property names, call it once with a small limit to see them.",
      inputSchema: {
        database_id: z
          .string()
          .describe("Data source ID from search_notion, or a database ID"),
        filter: z
          .record(z.unknown())
          .optional()
          .describe(
            'Optional Notion filter object, for example {"property": "Status", "status": {"equals": "Done"}}',
          ),
        limit: limitSchema,
        cursor: cursorSchema,
      },
      annotations: { readOnlyHint: true },
    },
    async ({ database_id, filter, limit, cursor }) =>
      runTool(async () => {
        checkId(database_id);
        const { rows, nextCursor } = await queryDatabase(
          notion,
          database_id,
          filter as NotionFilter,
          { limit, cursor },
        );
        if (rows.length === 0) {
          return addCursor("No rows found.", nextCursor);
        }
        const text = rows.map(rowToText).join("\n\n");
        return addCursor(text, nextCursor);
      }),
  );
}
