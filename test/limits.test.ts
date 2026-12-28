import { expect, test, vi } from "vitest";
import {
  DATABASE_ID,
  PAGE_ID,
  SOURCE_ID,
  callTool,
  database,
  listOf,
  page,
  richText,
} from "./helpers.js";

const row = page(PAGE_ID, {
  Name: { type: "title", title: [richText("Row")] },
});

function fakeSearch() {
  const search = vi.fn(async () => listOf([row], "cursor-2"));
  return { notion: { search }, list: search, args: { query: "row" } };
}

function fakeQuery() {
  const query = vi.fn(async () => listOf([row], "cursor-2"));
  const notion = {
    databases: {
      retrieve: async () => database([{ id: SOURCE_ID, name: "Tasks" }]),
    },
    dataSources: { query },
  };
  return { notion, list: query, args: { database_id: DATABASE_ID } };
}

const tools = [
  { name: "search_notion", fake: fakeSearch },
  { name: "query_database", fake: fakeQuery },
];

test.each(tools)(
  "$name returns one page of 20 and the next cursor",
  async ({ name, fake }) => {
    const { notion, list, args } = fake();
    // Without a limit the old code would loop forever on this fake.
    list.mockImplementationOnce(async () => listOf([row], "cursor-2"));
    list.mockImplementation(async () => listOf([row], null));

    const result = await callTool(notion, name, args);

    expect(list).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenCalledWith(
      expect.objectContaining({ page_size: 20 }),
    );
    expect(result.text).toContain("Next cursor: cursor-2");
  },
);

test.each(tools)(
  "$name passes limit and cursor to Notion",
  async ({ name, fake }) => {
    const { notion, list, args } = fake();
    list.mockImplementation(async () => listOf([row], null));

    const result = await callTool(notion, name, {
      ...args,
      limit: 5,
      cursor: "cursor-2",
    });

    expect(list).toHaveBeenCalledWith(
      expect.objectContaining({ page_size: 5, start_cursor: "cursor-2" }),
    );
    expect(result.text).not.toContain("Next cursor");
  },
);

test.each(tools)("$name rejects a limit over 100", async ({ name, fake }) => {
  const { notion, list, args } = fake();
  list.mockImplementation(async () => listOf([row], null));

  const result = await callTool(notion, name, { ...args, limit: 101 });

  expect(result.isError).toBe(true);
  expect(list).not.toHaveBeenCalled();
});

test("get_page_content stops at the maximum length and says so", async () => {
  // 50 pages of results with 100,000 characters each.
  const list = vi.fn(async ({ start_cursor }: { start_cursor?: string }) => {
    const number = Number(start_cursor ?? "1");
    const blocks = Array.from({ length: 100 }, (_, index) => ({
      object: "block",
      id: `${number}-${index}`,
      type: "paragraph",
      paragraph: { rich_text: [richText("x".repeat(1000))] },
      has_children: false,
    }));
    if (number === 50) {
      return listOf(blocks);
    }
    return listOf(blocks, String(number + 1));
  });

  const result = await callTool(
    { blocks: { children: { list } } },
    "get_page_content",
    { page_id: PAGE_ID },
  );

  expect(result.text.length).toBeLessThan(51_000);
  expect(result.text).toContain("Truncated");
  expect(list).toHaveBeenCalledTimes(1);
});
