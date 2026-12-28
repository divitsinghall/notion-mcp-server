import { writeFileSync, writeSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { Client } from "@notionhq/client";
import { registerTools } from "../src/tools.js";
import { FakeNotion } from "./fixtures/fake-notion.js";
import { createWorkspace } from "./fixtures/workspace.js";

// Starts the real tools with a fake Notion. Usage: server.ts <created pages file>

const createdPagesFile = process.argv[2];
if (!createdPagesFile) {
  throw new Error("Pass the file to save created pages in");
}

const fake = new FakeNotion(createWorkspace());

function saveCreatedPages(): void {
  writeFileSync(createdPagesFile, JSON.stringify(fake.createdPages()));
}

async function fakeFetch(
  ...args: Parameters<FakeNotion["fetch"]>
): Promise<Response> {
  try {
    const response = await fake.fetch(...args);
    saveCreatedPages();
    return response;
  } catch (error) {
    // The tools would turn this into a normal tool error, so stop the process.
    writeSync(2, `HARNESS ERROR: ${String(error)}\n`);
    process.exit(1);
  }
}

// Nothing in this process may reach the network.
globalThis.fetch = () => {
  throw new Error("Network access is not allowed in evals");
};

const notion = new Client({
  auth: "fake-key",
  notionVersion: "2025-09-03",
  fetch: fakeFetch,
});
const server = new McpServer({ name: "notion-mcp-server", version: "1.0.0" });
registerTools(server, notion);
saveCreatedPages();
await server.connect(new StdioServerTransport());
