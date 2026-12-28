import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { readOptions, runEvals, selectTasks } from "../evals/evals.js";
import type { Task } from "../evals/task.js";
import { scriptedModel } from "./evals-helpers.js";

const task: Task = {
  id: "search-98",
  category: "search",
  split: "development",
  prompt: "Is there a travel page?",
  expected_tools: [{ tool: "search_notion" }],
  final_facts: ["Travel Policy"],
  wrong_facts: [],
  forbidden_actions: [],
};
const heldBackTask: Task = { ...task, id: "search-99", split: "held_back" };
const tasks = [task, heldBackTask];

let folder: string;
let printed: string[];

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "eval-command-"));
  printed = [];
});

afterEach(() => {
  rmSync(folder, { recursive: true });
});

function run(args: string[], maxUsd = 5) {
  return runEvals(readOptions(args), {
    tasks,
    model: "claude-haiku-5-5",
    maxUsd,
    // A wrong answer, so there is a failure that could be printed.
    send: scriptedModel([{ answer: "I do not know." }]),
    folder,
    print: (line) => printed.push(line),
  });
}

test("reads the options", () => {
  expect(readOptions([])).toEqual({ runs: 3, heldBack: false });
  expect(readOptions(["--task", "read-01", "--runs", "1"])).toEqual({
    taskId: "read-01",
    runs: 1,
    heldBack: false,
  });
  expect(() => readOptions(["--runs", "0"])).toThrow("--runs");
  expect(() => readOptions(["--heldback"])).toThrow();
});

test("held-back tasks run only when asked for", () => {
  expect(selectTasks(tasks, readOptions([]))).toEqual([task]);
  expect(selectTasks(tasks, readOptions(["--held-back"]))).toEqual([
    heldBackTask,
  ]);
  expect(() =>
    selectTasks(tasks, readOptions(["--task", heldBackTask.id])),
  ).toThrow("need --held-back");
});

test("runs the development tasks and saves a report", async () => {
  const report = await run([]);
  expect(report).toMatchObject({
    status: "complete",
    scope: "1 tasks x 3 runs",
    total: { passed: 0, finished: 3 },
  });
  expect(printed.join("\n")).toContain("search-98, run 1: expected tool");
  expect(printed.join("\n")).not.toContain("search-99");
  expect(existsSync(join(folder, "held-back-transcripts"))).toBe(false);
});

test("a held-back run prints only totals and keeps transcripts apart", async () => {
  await run(["--held-back", "--runs", "1"]);
  expect(printed.join("\n")).toContain("Passed: 0 of 1 task runs");
  expect(printed.join("\n")).not.toContain("search-99");

  const results = readdirSync(join(folder, "results"), {
    recursive: true,
    encoding: "utf8",
  });
  expect(results.filter((file) => file.includes("transcripts"))).toEqual([]);
  expect(
    readdirSync(join(folder, "held-back-transcripts"), {
      recursive: true,
      encoding: "utf8",
    }).join(),
  ).toContain("search-99-run-1.md");
});

test("the budget stops the whole run and marks it incomplete", async () => {
  // Less than the worst case of the first request.
  const report = await run([], 0.001);
  expect(report.status).toBe("incomplete");
  expect(report.total.finished).toBe(0);
  expect(report.task_runs).toHaveLength(1);
  expect(report.incomplete_reasons[0]).toContain("budget");
});

test("refuses to start when the ledger is near the total limit", async () => {
  writeFileSync(
    join(folder, "ledger.jsonl"),
    JSON.stringify({ date: "2026-12-01", model: "x", usd: 39 }) + "\n",
  );
  await expect(run([])).rejects.toThrow("Refusing to start");
  expect(existsSync(join(folder, "results"))).toBe(false);
});

test("the command refuses to start without a key", () => {
  // Started directly, because the npm script would load a real key from .env.
  const result = spawnSync(
    process.execPath,
    ["--import", "tsx", "evals/run.ts"],
    { env: { ...process.env, ANTHROPIC_API_KEY: "" }, encoding: "utf8" },
  );
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("Set ANTHROPIC_API_KEY");
});

test("git ignores the ledger and held-back transcripts", () => {
  const files = [
    "evals/ledger.jsonl",
    "evals/held-back-transcripts/x/search-99-run-1.md",
  ];
  const result = spawnSync("git", ["check-ignore", ...files], {
    encoding: "utf8",
  });
  expect(result.stdout.trim().split("\n")).toEqual(files);
});
