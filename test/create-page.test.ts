import { APIErrorCode } from "@notionhq/client";
import { expect, test, vi } from "vitest";
import { PAGE_ID, apiError, callTool } from "./helpers.js";

const PARENT_ID = "55555555-5555-5555-5555-555555555555";

interface Block {
  type: string;
  [key: string]: unknown;
}

interface BlockContent {
  rich_text: { text: { content: string } }[];
  checked?: boolean;
  language?: string;
}

type Request = { children: Block[] };

function fakeNotion() {
  const create = vi.fn<(args: Request) => Promise<{ id: string }>>();
  const append = vi.fn<(args: Request) => Promise<object>>();
  create.mockResolvedValue({ id: PAGE_ID });
  append.mockResolvedValue({});
  return { pages: { create }, blocks: { children: { append } } };
}

async function createWith(notion: unknown, content: string) {
  return await callTool(notion, "create_page", {
    parent_id: PARENT_ID,
    title: "Test",
    content,
  });
}

function contentOf(block: Block): BlockContent {
  return block[block.type] as BlockContent;
}

function textOf(block: Block): string {
  return contentOf(block)
    .rich_text.map((item) => item.text.content)
    .join("");
}

test("converts basic Markdown to blocks", async () => {
  const notion = fakeNotion();
  const content = [
    "# Title",
    "## Part",
    "### Detail",
    "First line",
    "second line",
    "",
    "Next paragraph",
    "- bullet",
    "1. step one",
    "2. step two",
    "- [ ] open",
    "- [x] done",
    "> quote",
    "```ts",
    "# not a heading",
    "```",
  ].join("\n");

  await createWith(notion, content);

  const { children } = notion.pages.create.mock.calls[0][0];
  expect(children.map((block) => [block.type, textOf(block)])).toEqual([
    ["heading_1", "Title"],
    ["heading_2", "Part"],
    ["heading_3", "Detail"],
    ["paragraph", "First line\nsecond line"],
    ["paragraph", "Next paragraph"],
    ["bulleted_list_item", "bullet"],
    ["numbered_list_item", "step one"],
    ["numbered_list_item", "step two"],
    ["to_do", "open"],
    ["to_do", "done"],
    ["quote", "quote"],
    ["code", "# not a heading"],
  ]);
  expect(contentOf(children[8]).checked).toBe(false);
  expect(contentOf(children[9]).checked).toBe(true);
  expect(contentOf(children[11]).language).toBe("typescript");
});

test("splits text longer than 2000 characters", async () => {
  const notion = fakeNotion();
  // The emoji sits across the 2000 character boundary.
  const text = "a".repeat(1999) + "\u{1F600}" + "b".repeat(2500);

  await createWith(notion, text);

  const { children } = notion.pages.create.mock.calls[0][0];
  const pieces = contentOf(children[0]).rich_text.map(
    (item) => item.text.content,
  );
  expect(pieces.map((piece) => piece.length)).toEqual([1999, 2000, 502]);
  expect(pieces.join("")).toBe(text);
});

test("sends at most 100 blocks per request, in order", async () => {
  const notion = fakeNotion();
  const lines = Array.from({ length: 250 }, (_, index) => `- item ${index}`);

  const result = await createWith(notion, lines.join("\n"));

  const first = notion.pages.create.mock.calls[0][0].children;
  const rest = notion.blocks.children.append.mock.calls.map(
    (call) => call[0].children,
  );
  expect([first, ...rest].map((batch) => batch.length)).toEqual([100, 100, 50]);
  expect([first, ...rest].flat().map(textOf)).toEqual(
    lines.map((line) => line.slice(2)),
  );
  expect(result.isError).toBe(false);
});

test("keeps every request under 500KB", async () => {
  const notion = fakeNotion();
  // Each of these characters takes 3 bytes in UTF-8.
  const text = "\u4e2d".repeat(400_000);

  await createWith(notion, text);

  const requests = [
    notion.pages.create.mock.calls[0][0],
    ...notion.blocks.children.append.mock.calls.map((call) => call[0]),
  ];
  for (const request of requests) {
    expect(Buffer.byteLength(JSON.stringify(request))).toBeLessThan(500_000);
  }
  expect(
    requests
      .flatMap((request) => request.children)
      .map(textOf)
      .join(""),
  ).toBe(text);
});

test("reports an incomplete page when a later batch fails", async () => {
  const notion = fakeNotion();
  notion.blocks.children.append.mockRejectedValue(
    apiError(APIErrorCode.InternalServerError, 500, "Unexpected error."),
  );
  const lines = Array.from({ length: 150 }, (_, index) => `- item ${index}`);

  const result = await createWith(notion, lines.join("\n"));

  expect(result.isError).toBe(true);
  expect(result.text).toContain(PAGE_ID);
  expect(result.text).toContain("incomplete");
  expect(result.text).toContain("100 of 150 blocks");
  expect(result.text).toContain("Unexpected error.");
  // Retry advice here would lead to a duplicate page.
  expect(result.text).not.toContain("Try again");
});
