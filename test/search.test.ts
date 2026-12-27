import { expect, test } from "vitest";
import { PAGE_ID, callTool, listOf, page, richText } from "./helpers.js";

test("finds the title whatever the property is called", async () => {
  const task = page(PAGE_ID, {
    Status: { type: "status", status: null },
    "Task name": { type: "title", title: [richText("Ship it")] },
  });
  const notion = { search: async () => listOf([task]) };

  const result = await callTool(notion, "search_notion", { query: "ship" });

  expect(result.text).toContain("Ship it");
});
