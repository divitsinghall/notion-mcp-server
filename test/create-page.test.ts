import { APIErrorCode } from "@notionhq/client";
import { expect, test, vi } from "vitest";
import { PAGE_ID, apiError, callTool } from "./helpers.js";

const PARENT_ID = "55555555-5555-5555-5555-555555555555";

interface Block {
  type: string;
  [key: string]: unknown;
}

interface RichText {
  text: { content: string; link?: { url: string } };
  annotations?: { bold: boolean };
}

interface BlockContent {
  rich_text: RichText[];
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

/** Creates a page from one block of text and returns [text, style] pairs. */
async function formatted(content: string) {
  const notion = fakeNotion();
  await createWith(notion, content);
  const { children } = notion.pages.create.mock.calls[0][0];
  return contentOf(children[0]).rich_text.map((item) => {
    const styles = [];
    if (item.annotations?.bold) {
      styles.push("bold");
    }
    if (item.text.link) {
      styles.push(item.text.link.url);
    }
    return [item.text.content, styles.join(" ")];
  });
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

const URL_A = "https://example.com/a";

test.each([
  {
    name: "bold and links",
    content: `See **this** and [docs](${URL_A}) now`,
    expected: [
      ["See ", ""],
      ["this", "bold"],
      [" and ", ""],
      ["docs", URL_A],
      [" now", ""],
    ],
  },
  {
    name: "a bold link as the reader prints it",
    content: `[**docs**](${URL_A})`,
    expected: [["docs", `bold ${URL_A}`]],
  },
  {
    name: "a link inside bold text",
    content: `**see [docs](${URL_A})**`,
    expected: [
      ["see ", "bold"],
      ["docs", `bold ${URL_A}`],
    ],
  },
  {
    name: "a URL with parentheses",
    content: "[wiki](http://example.com/Foo_(bar))",
    expected: [["wiki", "http://example.com/Foo_(bar)"]],
  },
  {
    name: "bold text around inline code",
    content: "**use `x` now**",
    expected: [["use `x` now", "bold"]],
  },
  {
    name: "text around inline code, but not the code",
    content: "**a** `**b**` **c**",
    expected: [
      ["a", "bold"],
      [" `**b**` ", ""],
      ["c", "bold"],
    ],
  },
  {
    name: "bold and links after an unmatched backtick",
    content: `a \` b **c** [docs](${URL_A})`,
    expected: [
      ["a ` b ", ""],
      ["c", "bold"],
      [" ", ""],
      ["docs", URL_A],
    ],
  },
  {
    name: "bold in a list item",
    content: "- **done** today",
    expected: [
      ["done", "bold"],
      [" today", ""],
    ],
  },
])("formats $name", async ({ content, expected }) => {
  expect(await formatted(content)).toEqual(expected);
});

test.each([
  "an unmatched ** marker",
  "Use `**args` or `**kwargs` here",
  "`[x](http://a.b)`",
  "2 ** 3 ** 4",
  "f(**args, **more)",
  "****",
  "[file](ftp://example.com/a)",
  "[mail](mailto:a@example.com)",
  "[**page**](/some-page)",
  "[bad](https://)",
  `![image](${URL_A})`,
])("leaves this as typed: %s", async (content) => {
  expect(await formatted(content)).toEqual([[content, ""]]);
});

test("leaves a link with a URL over 2000 characters as typed", async () => {
  const content = `[long](https://example.com/${"a".repeat(2000)})`;
  const pieces = await formatted(content);
  expect(pieces.map(([text]) => text).join("")).toBe(content);
  expect(pieces.every(([, style]) => style === "")).toBe(true);
});

test("keeps bold text when only one of three markers is unmatched", async () => {
  expect(await formatted("**a** and **b")).toEqual([
    ["a", "bold"],
    [" and **b", ""],
  ]);
});

test("does not format text inside code blocks", async () => {
  const code = `**not bold** [not a link](${URL_A})`;
  expect(await formatted("```\n" + code + "\n```")).toEqual([[code, ""]]);
});

test("keeps the limits for long text with bold and links", async () => {
  const notion = fakeNotion();
  // The URL is repeated on every piece, so it counts towards the 500KB too.
  const url = "https://example.com/" + "\u4e2d".repeat(1900);
  const label = "\u4e2d".repeat(200_000);
  const bold = "b".repeat(4500);

  await createWith(notion, `**${bold}** [${label}](${url})`);

  const requests = [
    notion.pages.create.mock.calls[0][0],
    ...notion.blocks.children.append.mock.calls.map((call) => call[0]),
  ];
  for (const request of requests) {
    expect(Buffer.byteLength(JSON.stringify(request))).toBeLessThan(500_000);
  }
  const blocks = requests.flatMap((request) => request.children);
  for (const block of blocks) {
    expect(contentOf(block).rich_text.length).toBeLessThanOrEqual(50);
  }
  const pieces = blocks.flatMap((block) => contentOf(block).rich_text);
  for (const piece of pieces) {
    expect(piece.text.content.length).toBeLessThanOrEqual(2000);
  }
  const boldPieces = pieces.filter((piece) => piece.annotations?.bold);
  const linkPieces = pieces.filter((piece) => piece.text.link?.url === url);
  expect(boldPieces.map((piece) => piece.text.content).join("")).toBe(bold);
  expect(linkPieces.map((piece) => piece.text.content).join("")).toBe(label);
});

test("turns a line with only --- into a divider", async () => {
  const notion = fakeNotion();
  const content = "above\n---\nbelow --- here\n```\n---\n```";

  await createWith(notion, content);

  const { children } = notion.pages.create.mock.calls[0][0];
  expect(children.map((block) => block.type)).toEqual([
    "paragraph",
    "divider",
    "paragraph",
    "code",
  ]);
  expect(children[1].divider).toEqual({});
  expect(textOf(children[2])).toBe("below --- here");
  expect(textOf(children[3])).toBe("---");
});

test.each(["c#", "C#", "csharp"])(
  "keeps the language of a %s code block",
  async (language) => {
    const notion = fakeNotion();

    await createWith(notion, "```" + language + "\nvar x = 1;\n```");

    const { children } = notion.pages.create.mock.calls[0][0];
    expect(contentOf(children[0]).language).toBe("c#");
  },
);
