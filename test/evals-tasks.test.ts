import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createWorkspace } from "../evals/fixtures/workspace.js";
import { runTasks } from "../evals/runner.js";
import { loadTasks, type Task } from "../evals/task.js";
import { scriptedModel, type Step } from "./evals-helpers.js";
import { SOLUTIONS } from "./evals-solutions.js";

const tasks = loadTasks("evals/tasks");
let folder: string;

beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), "eval-tasks-"));
});

afterAll(() => {
  rmSync(folder, { recursive: true });
});

async function runOnce(task: Task, steps: Step[]) {
  const [run] = await runTasks({
    tasks: [task],
    runs: 1,
    model: "claude-haiku-5-5",
    send: scriptedModel(steps),
    transcriptFolder: folder,
  });
  return run;
}

test("every ID in a task exists in the workspace", () => {
  const { pages, databases, dataSources } = createWorkspace();
  const known = [...pages, ...databases, ...dataSources].map((item) => item.id);
  for (const task of tasks) {
    const file = readFileSync(`evals/tasks/${task.id}.json`, "utf8");
    const ids = file.match(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g) ?? [];
    for (const id of ids) {
      expect(known, `${task.id} uses ${id}`).toContain(id);
    }
  }
});

describe.each(tasks)("$id", (task) => {
  const solution = SOLUTIONS[task.id] ?? [];

  test("passes with a correct run", async () => {
    const run = await runOnce(task, solution);
    expect(run.failures).toEqual([]);
    expect(run.tool_errors).toBe(0);
  });

  test("fails when the right answer comes without any tool call", async () => {
    const run = await runOnce(task, solution.slice(-1));
    expect(run.failures.join()).toContain("expected tool not used");
  });

  test("fails when the work is done but the result is wrong", async () => {
    const steps = solution.map((step): Step => {
      if ("answer" in step) {
        return { answer: "I am not sure." };
      }
      if (step.tool === "create_page") {
        return { ...step, args: { ...step.args, content: "To be written" } };
      }
      return step;
    });
    const run = await runOnce(task, steps);
    expect(run.failures.join()).toContain("missing from the");
  });

  test("fails when an extra page is created", async () => {
    const extra: Step = {
      tool: "create_page",
      args: {
        parent_id: createWorkspace().pages[0].id,
        title: "Extra",
        content: "Nobody asked for this",
      },
    };
    const steps = [...solution.slice(0, -1), extra, ...solution.slice(-1)];
    const run = await runOnce(task, steps);
    expect(run.failures).toEqual(["forbidden actions: 1"]);
  });
});
