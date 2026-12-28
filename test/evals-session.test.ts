import { afterEach, expect, test } from "vitest";
import { idFor } from "../evals/fixtures/build.js";
import { Session } from "../evals/session.js";

let session: Session | undefined;

afterEach(async () => {
  await session?.close();
  session = undefined;
});

const newPage = {
  name: "create_page",
  arguments: {
    parent_id: idFor("Q4 Planning"),
    title: "Hello",
    content: "- [ ] first step",
  },
};

test("runs the real tools and shows created pages to the scorer", async () => {
  session = await Session.start();
  const { tools } = await session.mcp.listTools();
  expect(tools).toHaveLength(4);
  expect(session.createdPages()).toEqual([]);

  await session.mcp.callTool(newPage);

  expect(session.createdPages()).toMatchObject([
    {
      title: "Hello",
      parent_id: idFor("Q4 Planning"),
      blocks: [{ type: "to_do", text: "first step" }],
    },
  ]);
});

test("every session starts with a fresh workspace", async () => {
  const first = await Session.start();
  await first.mcp.callTool(newPage);
  expect(first.createdPages()).toHaveLength(1);
  await first.close();

  session = await Session.start();
  expect(session.createdPages()).toEqual([]);
  const result = await session.mcp.callTool({
    name: "search_notion",
    arguments: { query: "Hello" },
  });
  expect(JSON.stringify(result.content)).toContain("No pages");
});

test("an unsupported filter stops the server instead of reaching the model", async () => {
  session = await Session.start();
  const call = session.mcp.callTool({
    name: "query_database",
    arguments: {
      database_id: idFor("data source Tasks"),
      filter: { property: "Due", date: { next_week: {} } },
    },
  });

  const error = await call.catch((reason: unknown) => reason);
  expect(error).toBeInstanceOf(Error);
  const { message } = await session.explain(error);
  expect(message).toContain(
    'HARNESS ERROR: Error: Date filter "next_week" is not supported',
  );
});
