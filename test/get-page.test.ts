import { expect, test, vi } from "vitest";
import { PAGE_ID, callTool, listOf, richText } from "./helpers.js";

function block(
  id: string,
  type: string,
  content: Record<string, unknown>,
  hasChildren = false,
) {
  return {
    object: "block",
    id,
    type,
    [type]: content,
    has_children: hasChildren,
  };
}

function textBlock(
  id: string,
  type: string,
  text: string,
  hasChildren = false,
) {
  return block(id, type, { rich_text: [richText(text)] }, hasChildren);
}

/** Serves blocks by parent ID. Asking for an unknown parent is an error. */
function fakeNotion(children: Record<string, unknown[]>) {
  const list = vi.fn(async ({ block_id }: { block_id: string }) => {
    if (children[block_id] === undefined) {
      throw new Error(`Unexpected request for children of ${block_id}`);
    }
    return listOf(children[block_id]);
  });
  return { blocks: { children: { list } } };
}

async function read(notion: unknown): Promise<string> {
  const result = await callTool(notion, "get_page_content", {
    page_id: PAGE_ID,
  });
  return result.text;
}

test("indents nested blocks and numbers ordered lists", async () => {
  const notion = fakeNotion({
    [PAGE_ID]: [
      textBlock("a", "numbered_list_item", "first"),
      textBlock("b", "numbered_list_item", "second", true),
      textBlock("c", "numbered_list_item", "third"),
      textBlock("d", "paragraph", "break"),
      textBlock("e", "numbered_list_item", "new list"),
    ],
    b: [
      textBlock("f", "numbered_list_item", "inner one"),
      textBlock("g", "numbered_list_item", "inner two"),
      block("h", "code", { rich_text: [richText("x\ny")], language: "sql" }),
    ],
  });

  expect(await read(notion)).toBe(
    [
      "1. first",
      "2. second",
      "  1. inner one",
      "  2. inner two",
      "  ```sql",
      "  x",
      "  y",
      "  ```",
      "3. third",
      "break",
      "1. new list",
    ].join("\n"),
  );
});

test("renders links and bold text", async () => {
  const notion = fakeNotion({
    [PAGE_ID]: [
      block("a", "paragraph", {
        rich_text: [
          richText("See "),
          richText("the docs", false, "https://example.com"),
          richText(" now", true),
        ],
      }),
    ],
  });

  expect(await read(notion)).toBe(
    "See [the docs](https://example.com) **now**",
  );
});

test("renders tables", async () => {
  const notion = fakeNotion({
    [PAGE_ID]: [
      block("t", "table", { has_column_header: true, table_width: 2 }, true),
    ],
    t: [
      block("r1", "table_row", {
        cells: [[richText("Name")], [richText("Qty")]],
      }),
      block("r2", "table_row", { cells: [[richText("a|b")], [richText("2")]] }),
    ],
  });

  expect(await read(notion)).toBe(
    ["| Name | Qty |", "| --- | --- |", "| a\\|b | 2 |"].join("\n"),
  );
});

test("does not walk into child pages", async () => {
  const notion = fakeNotion({
    [PAGE_ID]: [block("child-id", "child_page", { title: "Child" }, true)],
    "child-id": [textBlock("x", "paragraph", "content of the child page")],
  });

  expect(await read(notion)).toBe("[Page: Child (child-id)]");
});

test("reads columns without adding indentation", async () => {
  const notion = fakeNotion({
    [PAGE_ID]: [block("cl", "column_list", {}, true)],
    cl: [block("c1", "column", {}, true), block("c2", "column", {}, true)],
    c1: [textBlock("a", "paragraph", "left")],
    c2: [textBlock("b", "paragraph", "right")],
  });

  expect(await read(notion)).toBe("left\nright");
});

test("marks unsupported blocks instead of dropping them", async () => {
  const notion = fakeNotion({
    [PAGE_ID]: [
      textBlock("a", "paragraph", "before"),
      block("b", "image", {}),
      { object: "block", id: "c" },
    ],
  });

  expect(await read(notion)).toBe(
    "before\n[Unsupported block: image]\n[Unsupported block: no access]",
  );
});
