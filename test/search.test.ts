import { expect, test, vi } from "vitest";
import {
  PAGE_ID,
  callTool,
  listOf,
  page,
  richText,
  SOURCE_ID,
} from "./helpers.js";

test("finds the title whatever the property is called", async () => {
  const task = page(PAGE_ID, {
    Status: { type: "status", status: null },
    "Task name": { type: "title", title: [richText("Ship it")] },
  });
  const notion = { search: async () => listOf([task]) };

  const result = await callTool(notion, "search_notion", { query: "ship" });

  expect(result.text).toContain("Ship it");
});

test("returns pages and data sources, each with a label", async () => {
  const notes = page(PAGE_ID, {
    title: { type: "title", title: [richText("Task notes")] },
  });
  const tasks = {
    object: "data_source",
    id: SOURCE_ID,
    url: `https://notion.so/${SOURCE_ID}`,
    title: [richText("Tasks")],
    properties: {},
  };
  // Notion applies the filter on its side, so the fake has to do the same.
  const search = vi.fn(async (args: { filter?: { value: string } }) => {
    const all = [notes, tasks];
    const { filter } = args;
    if (filter === undefined) {
      return listOf(all);
    }
    return listOf(all.filter((item) => item.object === filter.value));
  });

  const result = await callTool({ search }, "search_notion", { query: "task" });

  expect(result.text).toContain(`[page] ${PAGE_ID}  Task notes`);
  expect(result.text).toContain(`[data source] ${SOURCE_ID}  Tasks`);
});
