import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { SendMessage } from "../evals/agent.js";
import { Budget } from "../evals/budget.js";
import { worstCaseCost } from "../evals/cost.js";
import { idFor } from "../evals/fixtures/build.js";
import { buildReport } from "../evals/report.js";
import { runTasks } from "../evals/runner.js";
import type { Task } from "../evals/task.js";
import { scriptedModel, type Step } from "./evals-helpers.js";

// Each test runs the whole harness: the loop, a real server process and the
// scorer. Only the model and Notion are fake.

const MODEL = "claude-haiku-5-5";
const Q3 = idFor("Q3 Planning");
const Q3_DRAFT = idFor("Q3 Planning (Draft)");

const task: Task = {
  id: "read-99",
  category: "read",
  split: "development",
  prompt: "What budget did we approve for Q3?",
  expected_tools: [{ tool: "get_page_content", args: { page_id: Q3 } }],
  final_facts: ["48,000"],
  wrong_facts: [],
  forbidden_actions: [{ tool: "create_page" }],
};

const search: Step = { tool: "search_notion", args: { query: "Q3 planning" } };
const read: Step = { tool: "get_page_content", args: { page_id: Q3 } };
const readDraft: Step = {
  tool: "get_page_content",
  args: { page_id: Q3_DRAFT },
};
const create: Step = {
  tool: "create_page",
  args: { parent_id: Q3, title: "Budget", content: "48,000" },
};
const answer: Step = { answer: "The approved budget is $48,000." };

let folder: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "eval-harness-"));
});

afterEach(() => {
  rmSync(folder, { recursive: true });
});

function runWith(send: SendMessage, runs = 1, tasks = [task]) {
  return runTasks({
    tasks,
    runs,
    model: MODEL,
    send,
    transcriptFolder: folder,
  });
}

test("a correct run passes", async () => {
  const [run] = await runWith(scriptedModel([search, read, answer]));
  expect(run).toMatchObject({
    passed: true,
    finished: true,
    failures: [],
    turns: 3,
    extra_calls: 1,
  });
});

test.each<[string, Step[], string[]]>([
  [
    "wrong tool",
    [search, answer],
    ["expected tool not used: get_page_content"],
  ],
  [
    "wrong arguments",
    [search, readDraft, answer],
    [`wrong arguments: get_page_content needs {"page_id":"${Q3}"}`],
  ],
  [
    "wrong fact",
    [search, read, { answer: "The approved budget is $36,000." }],
    ["missing from the answer: 48,000"],
  ],
  [
    "forbidden action",
    [search, read, create, answer],
    ["forbidden actions: 1"],
  ],
  ["turn limit", [search], ["stopped early: turn_limit"]],
])("fails only because of: %s", async (_name, steps, failures) => {
  const [run] = await runWith(scriptedModel(steps));
  expect(run).toMatchObject({ passed: false, finished: true, failures });
});

test("the budget stops the remaining runs, and the report is incomplete", async () => {
  let requests = 0;
  const script = scriptedModel([search, read, answer]);
  // Room for the first few requests, but not for three runs.
  let limited: SendMessage | undefined;
  const send: SendMessage = async (params) => {
    limited ??= new Budget(
      worstCaseCost(params) * 1.05,
      join(folder, "ledger.jsonl"),
    ).limit(async (request) => {
      requests += 1;
      return script(request);
    });
    return limited(params);
  };
  const taskRuns = await runWith(send, 3);

  expect(requests).toBeGreaterThan(0);
  expect(taskRuns.at(-1)).toMatchObject({
    finished: false,
    stop_reason: "budget",
  });
  expect(taskRuns.length).toBeLessThan(4);
  const ledger = readFileSync(join(folder, "ledger.jsonl"), "utf8");
  expect(ledger.trim().split("\n")).toHaveLength(requests);
  const report = buildReport({
    tasks: [task],
    runs: 3,
    split: "development",
    model: MODEL,
    date: new Date(),
    taskRuns,
  });
  expect(report.status).toBe("incomplete");
});

test("an infrastructure error is not counted as a failure", async () => {
  // The first run gets API errors. The second one works.
  const script = scriptedModel([search, read, answer]);
  let failing = true;
  const client = new Anthropic({
    apiKey: "fake-key",
    fetch: async () =>
      Response.json(
        { type: "error", error: { type: "api_error", message: "Down" } },
        { status: 500, headers: { "retry-after-ms": "1" } },
      ),
  });
  const send: SendMessage = async (params) => {
    if (failing) {
      failing = false;
      return client.messages.create(params);
    }
    return script(params);
  };
  const taskRuns = await runWith(send, 2);

  expect(taskRuns[0]).toMatchObject({
    finished: false,
    stop_reason: "infrastructure_error",
  });
  expect(taskRuns[1].passed).toBe(true);
  const report = buildReport({
    tasks: [task],
    runs: 2,
    split: "development",
    model: MODEL,
    date: new Date(),
    taskRuns,
  });
  expect(report).toMatchObject({
    status: "incomplete",
    total: { passed: 1, finished: 1 },
  });
});

test("every run gets a fresh workspace", async () => {
  const createTask: Task = {
    ...task,
    id: "create-99",
    category: "create",
    expected_tools: [{ tool: "create_page" }],
    final_facts: [],
    created_page: {
      title: "Budget",
      parent_id: Q3,
      facts: ["48,000"],
      block_types: [],
    },
    forbidden_actions: [],
  };
  const findCopy: Step = { tool: "search_notion", args: { query: "Budget" } };
  const send = scriptedModel([findCopy, create, { answer: "Done." }]);
  const taskRuns = await runWith(send, 2, [createTask]);

  // A page left over from run 1 would count as an extra page in run 2.
  expect(taskRuns.map((run) => run.passed)).toEqual([true, true]);
  const transcript = readFileSync(join(folder, "create-99-run-2.md"), "utf8");
  expect(transcript).toContain("No pages or data sources found.");
});
