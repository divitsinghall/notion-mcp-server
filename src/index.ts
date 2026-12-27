import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createNotionClient } from "./notion.js";
import { registerTools } from "./tools.js";

const apiKey = process.env.NOTION_API_KEY;
if (!apiKey) {
  throw new Error("NOTION_API_KEY environment variable is required");
}

const notion = createNotionClient(apiKey);
const server = new McpServer({ name: "notion-mcp-server", version: "1.0.0" });
registerTools(server, notion);

const transport = new StdioServerTransport();
await server.connect(transport);
// stdout carries the MCP protocol, so diagnostics go to stderr.
console.error("Notion MCP server running");
