import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { expect, test } from "vitest";

test("starts, lists the tools and keeps stdout clean", async () => {
  const server = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
    env: { ...process.env, NOTION_API_KEY: "fake_key" },
  });
  const requests = [
    {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "test", version: "1.0.0" },
      },
    },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 2, method: "tools/list" },
  ];
  for (const request of requests) {
    server.stdin.write(JSON.stringify(request) + "\n");
  }

  const messages = [];
  try {
    for await (const line of createInterface({ input: server.stdout })) {
      // JSON.parse throws here if anything but JSON reaches stdout.
      const message = JSON.parse(line);
      expect(message.jsonrpc).toBe("2.0");
      messages.push(message);
      if (message.id === 2) {
        break;
      }
    }
  } finally {
    server.kill();
  }

  expect(messages).toHaveLength(2);
  const names = messages[1].result.tools.map(
    (tool: { name: string }) => tool.name,
  );
  expect(names).toEqual([
    "search_notion",
    "get_page_content",
    "create_page",
    "query_database",
  ]);
});
