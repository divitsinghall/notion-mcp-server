import { expect, test } from "vitest";
import {
  DATABASE_ID,
  OTHER_SOURCE_ID,
  PAGE_ID,
  SOURCE_ID,
  callTool,
  database,
  listOf,
  page,
  richText,
} from "./helpers.js";

async function queryRows(rows: unknown[]): Promise<string> {
  const notion = {
    databases: {
      retrieve: async () => database([{ id: SOURCE_ID, name: "Tasks" }]),
    },
    dataSources: { query: async () => listOf(rows) },
  };
  const result = await callTool(notion, "query_database", {
    database_id: DATABASE_ID,
  });
  return result.text;
}

test("returns page ID, URL and simple values instead of JSON", async () => {
  const user = { object: "user", id: "user-1", name: "Sam" };
  const row = page(PAGE_ID, {
    Name: { type: "title", title: [richText("Ship "), richText("it", true)] },
    Notes: { type: "rich_text", rich_text: [richText("line 1\nline 2")] },
    Points: { type: "number", number: 0 },
    Done: { type: "checkbox", checkbox: false },
    Status: { type: "status", status: { name: "In progress" } },
    Priority: { type: "select", select: null },
    Tags: {
      type: "multi_select",
      multi_select: [{ name: "a" }, { name: "b" }],
    },
    Due: { type: "date", date: { start: "2026-01-01", end: "2026-01-05" } },
    Owner: { type: "people", people: [user, { object: "user", id: "user-2" }] },
    Link: { type: "url", url: "https://example.com" },
    Files: { type: "files", files: [{ name: "plan.pdf" }] },
    Blocks: { type: "relation", relation: [{ id: "page-9" }], has_more: true },
    Total: { type: "formula", formula: { type: "number", number: 7 } },
    Sum: { type: "rollup", rollup: { type: "number", number: 12 } },
    Names: {
      type: "rollup",
      rollup: {
        type: "array",
        array: [{ type: "title", title: [richText("Other")] }],
      },
    },
    Huge: { type: "rollup", rollup: { type: "unsupported", unsupported: {} } },
    Ticket: { type: "unique_id", unique_id: { prefix: "ENG", number: 4 } },
    Press: { type: "button", button: {} },
  });

  expect(await queryRows([row])).toBe(
    [
      `[page] ${PAGE_ID}`,
      `URL: https://notion.so/${PAGE_ID}`,
      "Name: Ship it",
      "Notes: line 1 line 2",
      "Points: 0",
      "Done: no",
      "Status: In progress",
      "Priority: (empty)",
      "Tags: a, b",
      "Due: 2026-01-01 to 2026-01-05",
      "Owner: Sam, user-2",
      "Link: https://example.com",
      "Files: plan.pdf",
      "Blocks: page-9 (more not shown)",
      "Total: 7",
      "Sum: 12",
      "Names: Other",
      "Huge: (not available)",
      "Ticket: ENG-4",
      "Press: (not available)",
    ].join("\n"),
  );
});

test("labels data sources and rows without access", async () => {
  // A wiki database can return data sources as rows.
  const source = {
    object: "data_source",
    id: OTHER_SOURCE_ID,
    url: "https://notion.so/source",
    title: [richText("Nested")],
    properties: {},
  };

  const text = await queryRows([source, { object: "page", id: PAGE_ID }]);

  expect(text).toBe(
    [
      `[data source] ${OTHER_SOURCE_ID}`,
      "URL: https://notion.so/source",
      "Title: Nested",
      "",
      `[page] ${PAGE_ID}`,
      "(no access to the properties)",
    ].join("\n"),
  );
});
