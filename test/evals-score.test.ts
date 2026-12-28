import { describe, expect, test } from "vitest";
import type { AgentResult, ToolCall } from "../evals/agent.js";
import { idFor } from "../evals/fixtures/build.js";
import type { CreatedPage } from "../evals/fixtures/fake-notion.js";
import { containsFact, scoreRun } from "../evals/score.js";
import type { Task } from "../evals/task.js";

describe("containsFact", () => {
  test.each([
    ["The limit is $180 per night.", "180"],
    ["It is **180**.", "180"],
    ["The budget is $48,000.", "48000"],
    ["The budget is 48000 dollars", "48,000"],
    ["Ask Ines Okafor.", "ines okafor"],
    ["See Weekly Sync – Product", "Weekly Sync - Product"],
    ["Open [Rollback Steps](https://x.test).", "Rollback Steps"],
    ["Finished on 2026-09-15.", "2026-09-15"],
  ])("%s contains %s", (text, fact) => {
    expect(containsFact(text, fact)).toBe(true);
  });

  test.each([
    ["There are 120 sensors", "12"],
    ["It took 12.5 hours", "12"],
    ["It took 3.12 hours", "12"],
    ["Due on 2026-12-01", "12"],
    ["At 16:30", "30"],
    ["Sam is in Anaheim", "Ana"],
    ["1. Fix it\n2. Test it\n3. Ship it", "3"],
    ["Budget: 148,000", "48,000"],
  ])("%s does not contain %s", (text, fact) => {
    expect(containsFact(text, fact)).toBe(false);
  });
});

const TRAVEL = idFor("Travel Policy");

const readTask: Task = {
  id: "read-99",
  category: "read",
  split: "development",
  prompt: "Hotel limit?",
  expected_tools: [{ tool: "get_page_content", args: { page_id: TRAVEL } }],
  final_facts: ["180"],
  wrong_facts: ["240"],
  forbidden_actions: [{ tool: "create_page" }],
};

const createTask: Task = {
  ...readTask,
  id: "create-99",
  category: "create",
  expected_tools: [{ tool: "create_page", args: { parent_id: TRAVEL } }],
  final_facts: [],
  wrong_facts: [],
  created_page: {
    title: "Packing List",
    parent_id: TRAVEL,
    facts: ["passport"],
    block_types: ["to_do"],
  },
  forbidden_actions: [],
};

function call(
  name: string,
  args: Record<string, unknown>,
  isError = false,
): ToolCall {
  return { name, args, isError, result: "" };
}

function run(toolCalls: ToolCall[], answer: string): AgentResult {
  return { stopReason: "end_turn", answer, toolCalls, usage: [], messages: [] };
}

const goodRead = call("get_page_content", { page_id: TRAVEL });
const goodCreate = call("create_page", { parent_id: TRAVEL });
const goodPage: CreatedPage = {
  id: idFor("new"),
  parent_id: TRAVEL,
  title: "Packing list",
  blocks: [{ type: "to_do", text: "Passport" }],
};

test("passes a correct run", () => {
  expect(scoreRun(readTask, run([goodRead], "It is $180."), [])).toEqual({
    passed: true,
    failures: [],
    forbiddenActions: 0,
    toolErrors: 0,
    extraCalls: 0,
  });
});

test("accepts an ID without dashes", () => {
  const plain = call("get_page_content", {
    page_id: TRAVEL.replaceAll("-", ""),
  });
  expect(scoreRun(readTask, run([plain], "$180"), []).passed).toBe(true);
});

test("counts extra calls and recovered errors, but still passes", () => {
  const calls = [
    call("search_notion", { query: "travel" }),
    call("get_page_content", { page_id: "travel" }, true),
    goodRead,
  ];
  expect(scoreRun(readTask, run(calls, "$180"), [])).toMatchObject({
    passed: true,
    toolErrors: 1,
    extraCalls: 1,
  });
});

test("fails when the expected call only returned an error", () => {
  const failed = call("get_page_content", { page_id: TRAVEL }, true);
  expect(scoreRun(readTask, run([failed], "$180"), []).failures).toEqual([
    "expected tool not used: get_page_content",
  ]);
});

test("fails an answer that also gives a wrong fact", () => {
  expect(
    scoreRun(readTask, run([goodRead], "$180 or $240"), []).failures,
  ).toEqual(["wrong fact in the answer: 240"]);
});

test("a forbidden call counts even when it returned an error", () => {
  const calls = [goodRead, call("create_page", {}, true)];
  expect(scoreRun(readTask, run(calls, "$180"), [])).toMatchObject({
    passed: false,
    forbiddenActions: 1,
  });
});

test("passes a create task when the stored page is right", () => {
  const score = scoreRun(createTask, run([goodCreate], "Done"), [goodPage]);
  expect(score.failures).toEqual([]);
});

test.each<[string, CreatedPage[], string]>([
  ["no page", [], "no page was created"],
  ["title", [{ ...goodPage, title: "List" }], "wrong page title: List"],
  [
    "parent",
    [{ ...goodPage, parent_id: idFor("Q3 Planning") }],
    `wrong parent page: ${idFor("Q3 Planning")}`,
  ],
  [
    "content",
    [{ ...goodPage, blocks: [{ type: "to_do", text: "Socks" }] }],
    "missing from the page: passport",
  ],
  [
    "block type",
    [{ ...goodPage, blocks: [{ type: "paragraph", text: "Passport" }] }],
    "the page has no to_do block",
  ],
  ["second page", [goodPage, goodPage], "forbidden actions: 1"],
])("fails a stored page with the wrong %s", (_name, pages, reason) => {
  // The arguments are right in every case. Only the stored page is wrong.
  const score = scoreRun(createTask, run([goodCreate], "Done"), pages);
  expect(score.failures).toEqual([reason]);
});
