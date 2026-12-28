import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { loadTasks } from "../evals/task.js";

let folder: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "eval-tasks-"));
});

afterEach(() => {
  rmSync(folder, { recursive: true });
});

const validTask = {
  id: "read-01",
  category: "read",
  split: "development",
  prompt: "What is the hotel limit?",
  expected_tools: [{ tool: "get_page_content" }],
  final_facts: [["180", "one hundred and eighty"]],
  forbidden_actions: [{ tool: "create_page" }],
};

function save(file: string, task: unknown): void {
  writeFileSync(join(folder, file), JSON.stringify(task));
}

test("loads a valid task", () => {
  save("read-01.json", validTask);
  expect(loadTasks(folder)).toMatchObject([validTask]);
});

test("rejects a repeated ID", () => {
  save("a.json", validTask);
  save("b.json", validTask);
  expect(() => loadTasks(folder)).toThrow("b.json repeats the task ID read-01");
});

test("rejects an unknown field, so a typo cannot disable a check", () => {
  save("a.json", { ...validTask, final_fact: ["180"] });
  expect(() => loadTasks(folder)).toThrow("final_fact");
});

test("rejects an unknown tool", () => {
  save("a.json", { ...validTask, expected_tools: [{ tool: "read_page" }] });
  expect(() => loadTasks(folder)).toThrow("read_page");
});

test("rejects a task that has nothing to check in the answer", () => {
  save("a.json", { ...validTask, final_facts: [] });
  expect(() => loadTasks(folder)).toThrow("final_facts is required");
});

test("rejects a create task without the page it should create", () => {
  save("a.json", { ...validTask, category: "create" });
  expect(() => loadTasks(folder)).toThrow("created_page is required");
});
