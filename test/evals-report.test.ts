import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { idFor } from "../evals/fixtures/build.js";
import {
  buildReport,
  p95,
  reportToMarkdown,
  writeReport,
} from "../evals/report.js";
import { runTasks, type TaskRun } from "../evals/runner.js";
import type { Task } from "../evals/task.js";
import { scriptedModel } from "./evals-helpers.js";

const task: Task = {
  id: "read-99",
  category: "read",
  split: "development",
  prompt: "What is the hotel limit?",
  expected_tools: [{ tool: "get_page_content" }],
  final_facts: ["180"],
  wrong_facts: [],
  forbidden_actions: [],
};

const passedRun: TaskRun = {
  task_id: "read-99",
  category: "read",
  run: 1,
  finished: true,
  passed: true,
  stop_reason: "end_turn",
  failures: [],
  turns: 2,
  latency_ms: 1000,
  input_tokens: 500,
  output_tokens: 50,
  cache_write_tokens: 0,
  cache_read_tokens: 0,
  cost_usd: 0.01,
  tool_errors: 1,
  extra_calls: 1,
  forbidden_actions: 0,
};
const failedRun: TaskRun = {
  ...passedRun,
  run: 2,
  passed: false,
  failures: ["missing from the answer: 180"],
  turns: 3,
  latency_ms: 3000,
};
const input = {
  tasks: [task],
  runs: 2,
  split: "development" as const,
  model: "claude-haiku-5-5",
  date: new Date("2026-12-27T12:00:00Z"),
};

let folder: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "eval-report-"));
});

afterEach(() => {
  rmSync(folder, { recursive: true });
  vi.unstubAllEnvs();
});

test("p95 uses the nearest rank", () => {
  const values = Array.from({ length: 100 }, (_, index) => index + 1);
  expect(p95(values)).toBe(95);
  expect(p95([5, 1])).toBe(5);
  expect(p95([])).toBe(0);
});

test("adds up a complete run", () => {
  const report = buildReport({ ...input, taskRuns: [passedRun, failedRun] });
  expect(report).toMatchObject({
    status: "complete",
    total: { passed: 1, finished: 2 },
    tasks_passed_in_all_runs: 0,
    average_turns: 2.5,
    p95_latency_ms: 3000,
    input_tokens: 1000,
    cost_usd: 0.02,
    tool_errors: 2,
    categories: { read: { passed: 1, finished: 2 } },
  });
  expect(report.commit).toMatch(/^[0-9a-f]{40}$/);
  const markdown = reportToMarkdown(report);
  expect(markdown).toContain("| read | 1 of 2 (50.0%) |");
  expect(markdown).toContain(
    "| read-99, run 2 | missing from the answer: 180 |",
  );
});

test("a run that did not finish makes the report incomplete", () => {
  const broken: TaskRun = {
    ...failedRun,
    finished: false,
    stop_reason: "infrastructure_error",
    error: "529 Busy",
  };
  const report = buildReport({ ...input, taskRuns: [passedRun, broken] });
  expect(report.status).toBe("incomplete");
  expect(report.total).toEqual({ passed: 1, finished: 1 });
  expect(reportToMarkdown(report)).toContain("Do not use this as a result");
  expect(reportToMarkdown(report)).toContain("529 Busy");
});

test("a held-back report has only totals", () => {
  const report = buildReport({
    ...input,
    split: "held_back",
    taskRuns: [passedRun, failedRun],
  });
  expect(report.categories).toBeUndefined();
  expect(report.task_runs).toBeUndefined();
  expect(JSON.stringify(report)).not.toContain("read-99");
  expect(reportToMarkdown(report)).not.toContain("read-99");
});

test("saves transcripts and never writes a key", async () => {
  vi.stubEnv("ANTHROPIC_API_KEY", "secret-test-key");
  const taskRuns = await runTasks({
    tasks: [task],
    runs: 1,
    model: input.model,
    send: scriptedModel([
      {
        tool: "get_page_content",
        args: { page_id: idFor("Travel Policy") },
      },
      { answer: "It is $180. The key is secret-test-key." },
    ]),
    transcriptFolder: join(folder, "transcripts"),
  });
  writeReport(folder, buildReport({ ...input, runs: 1, taskRuns }));

  const files = readdirSync(folder, { recursive: true, encoding: "utf8" });
  expect(files.sort()).toEqual([
    "report.json",
    "report.md",
    "transcripts",
    "transcripts/read-99-run-1.json",
    "transcripts/read-99-run-1.md",
  ]);
  for (const file of files.filter((name) => name.includes("."))) {
    expect(readFileSync(join(folder, file), "utf8")).not.toContain(
      "secret-test-key",
    );
  }
  const transcript = readFileSync(
    join(folder, "transcripts/read-99-run-1.md"),
    "utf8",
  );
  expect(transcript).toContain("# read-99, run 1: passed");
  expect(transcript).toContain("Up to $180 per night");
});
