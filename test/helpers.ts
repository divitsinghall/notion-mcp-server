import { Client as McpClient } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { APIErrorCode, APIResponseError, type Client } from "@notionhq/client";
import { registerTools } from "../src/tools.js";

export const PAGE_ID = "11111111-1111-1111-1111-111111111111";
export const DATABASE_ID = "22222222-2222-2222-2222-222222222222";
export const SOURCE_ID = "33333333-3333-3333-3333-333333333333";
export const OTHER_SOURCE_ID = "44444444-4444-4444-4444-444444444444";

/** Connects an MCP client to the tools, using a fake or real Notion client. */
export async function connect(notion: unknown): Promise<McpClient> {
  const server = new McpServer({ name: "test-server", version: "1.0.0" });
  registerTools(server, notion as Client);
  const client = new McpClient({ name: "test-client", version: "1.0.0" });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  await client.connect(clientSide);
  return client;
}

export async function callTool(
  notion: unknown,
  name: string,
  args: Record<string, unknown>,
): Promise<{ text: string; isError: boolean }> {
  const client = await connect(notion);
  const result = await client.callTool({ name, arguments: args });
  await client.close();
  const content = result.content as { type: string; text: string }[];
  return { text: content[0].text, isError: result.isError === true };
}

export function listOf(results: unknown[], nextCursor: string | null = null) {
  return {
    object: "list",
    results,
    next_cursor: nextCursor,
    has_more: nextCursor !== null,
  };
}

export function richText(
  text: string,
  bold = false,
  href: string | null = null,
) {
  return {
    type: "text",
    text: { content: text, link: null },
    plain_text: text,
    href,
    annotations: { bold },
  };
}

export function page(id: string, properties: Record<string, unknown>) {
  return { object: "page", id, url: `https://notion.so/${id}`, properties };
}

export function database(sources: { id: string; name: string }[]) {
  return {
    object: "database",
    id: DATABASE_ID,
    title: [richText("Tasks")],
    description: [],
    url: `https://notion.so/${DATABASE_ID}`,
    data_sources: sources,
  };
}

export function apiError(
  code: APIErrorCode,
  status: number,
  message: string,
): APIResponseError {
  return new APIResponseError({
    code,
    status,
    message,
    headers: {},
    rawBodyText: "",
    additional_data: undefined,
    request_id: undefined,
  });
}

export function notFound(): APIResponseError {
  return apiError(
    APIErrorCode.ObjectNotFound,
    404,
    "Could not find object with ID.",
  );
}
