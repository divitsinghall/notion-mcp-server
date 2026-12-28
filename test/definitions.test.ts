import { expect, test } from "vitest";
import { connect } from "./helpers.js";

async function listTools() {
  const client = await connect({});
  const { tools } = await client.listTools();
  await client.close();
  return tools;
}

test("marks only the read tools as read-only", async () => {
  const tools = await listTools();
  const readOnly = tools
    .filter((tool) => tool.annotations?.readOnlyHint === true)
    .map((tool) => tool.name);
  expect(readOnly).toEqual([
    "search_notion",
    "get_page_content",
    "query_database",
  ]);
});

test("every description says when to use the tool", async () => {
  for (const tool of await listTools()) {
    expect(tool.description).toContain("Use this ");
  }
});
