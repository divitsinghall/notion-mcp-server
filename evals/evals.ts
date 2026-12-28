import { join } from "node:path";
import { parseArgs } from "node:util";
import type { SendMessage } from "./agent.js";
import { Budget } from "./budget.js";
import { DEFAULT_RUNS } from "./config.js";
import { getPrices } from "./cost.js";
import { buildReport, writeReport, type Report } from "./report.js";
import { runTasks, type TaskRun } from "./runner.js";
import type { Task } from "./task.js";

export interface Options {
  taskId?: string;
  runs: number;
  heldBack: boolean;
}

export function readOptions(args: string[]): Options {
  const { values } = parseArgs({
    args,
    options: {
      task: { type: "string" },
      runs: { type: "string", default: String(DEFAULT_RUNS) },
      "held-back": { type: "boolean", default: false },
    },
  });
  const runs = Number(values.runs);
  if (!Number.isInteger(runs) || runs < 1) {
    throw new Error("--runs must be a whole number above 0");
  }
  return { taskId: values.task, runs, heldBack: values["held-back"] };
}

/** Held-back tasks are never mixed with development tasks. */
export function selectTasks(tasks: Task[], options: Options): Task[] {
  let split: Task["split"] = "development";
  if (options.heldBack) {
    split = "held_back";
  }
  let selected = tasks.filter((task) => task.split === split);
  if (options.taskId !== undefined) {
    selected = selected.filter((task) => task.id === options.taskId);
  }
  if (selected.length === 0) {
    throw new Error(
      `No ${split} task matches. Held-back tasks need --held-back`,
    );
  }
  return selected;
}

export interface Setup {
  tasks: Task[];
  model: string;
  maxUsd: number;
  send: SendMessage;
  /** Holds the ledger, the reports and the transcripts. */
  folder: string;
  print: (line: string) => void;
}

function describeTaskRun(run: TaskRun): string {
  let outcome = "passed";
  if (!run.passed) {
    outcome = run.failures.join("; ");
  }
  return `${run.task_id}, run ${run.run}: ${outcome}`;
}

export async function runEvals(
  options: Options,
  setup: Setup,
): Promise<Report> {
  const { model, print } = setup;
  const tasks = selectTasks(setup.tasks, options);
  // Both checks stop the run before it can spend anything.
  getPrices(model);
  const budget = new Budget(setup.maxUsd, join(setup.folder, "ledger.jsonl"));

  const date = new Date();
  let name = date.toISOString().slice(0, 19).replaceAll(":", "-");
  let split: Task["split"] = "development";
  let transcriptFolder = join(setup.folder, "results", name, "transcripts");
  if (options.heldBack) {
    split = "held_back";
    // Git ignores this folder.
    transcriptFolder = join(setup.folder, "held-back-transcripts", name);
    name = `${name}-held-back`;
  }

  const taskRuns = await runTasks({
    tasks,
    runs: options.runs,
    model,
    send: budget.limit(setup.send),
    transcriptFolder,
    onTaskRun: (run) => {
      // The names of failed held-back tasks must stay unseen.
      if (!options.heldBack) {
        print(describeTaskRun(run));
      }
    },
  });

  const { runs } = options;
  const report = buildReport({ tasks, runs, split, model, date, taskRuns });
  const reportFolder = join(setup.folder, "results", name);
  writeReport(reportFolder, report);

  print(`Status: ${report.status}`);
  for (const reason of report.incomplete_reasons) {
    print(`- ${reason}`);
  }
  print(`Passed: ${report.total.passed} of ${report.total.finished} task runs`);
  print(`Forbidden actions: ${report.forbidden_actions}`);
  print(`Cost: $${report.cost_usd.toFixed(4)}`);
  print(`Report: ${reportFolder}`);
  return report;
}
