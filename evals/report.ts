import { execFileSync } from "node:child_process";
import { arch, cpus, release, type } from "node:os";
import { join } from "node:path";
import { writeOutput } from "./output.js";
import type { TaskRun } from "./runner.js";
import type { Task } from "./task.js";

interface PassCount {
  passed: number;
  finished: number;
}

export interface Report {
  status: "complete" | "incomplete";
  incomplete_reasons: string[];
  split: Task["split"];
  /** For example "30 tasks x 3 runs". */
  scope: string;
  commit: string;
  dirty: boolean;
  model: string;
  date: string;
  machine: string;
  planned_task_runs: number;
  total: PassCount;
  tasks_passed_in_all_runs: number;
  tasks: number;
  average_turns: number;
  p95_latency_ms: number;
  input_tokens: number;
  output_tokens: number;
  cache_write_tokens: number;
  cache_read_tokens: number;
  cost_usd: number;
  tool_errors: number;
  extra_calls: number;
  forbidden_actions: number;
  /** Left out for held-back tasks, so their failures stay unseen. */
  categories?: Record<string, PassCount>;
  task_runs?: TaskRun[];
}

export interface ReportInput {
  tasks: Task[];
  runs: number;
  split: Task["split"];
  model: string;
  date: Date;
  taskRuns: TaskRun[];
}

function git(...args: string[]): string {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

/** The smallest value that at least 95% of the values do not exceed. */
export function p95(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * 0.95) - 1];
}

function countPasses(taskRuns: TaskRun[]): PassCount {
  const finished = taskRuns.filter((run) => run.finished);
  return {
    passed: finished.filter((run) => run.passed).length,
    finished: finished.length,
  };
}

export function buildReport(input: ReportInput): Report {
  const { tasks, runs, split, taskRuns } = input;
  const planned = tasks.length * runs;
  const finished = taskRuns.filter((run) => run.finished);

  const reasons = new Set<string>();
  for (const run of taskRuns) {
    if (!run.finished) {
      reasons.add(`${run.stop_reason}: ${run.error ?? "no details"}`);
    }
  }
  let status: Report["status"] = "complete";
  if (finished.length < planned) {
    status = "incomplete";
  }

  const passedInAllRuns = tasks.filter((task) => {
    const passes = finished.filter(
      (run) => run.task_id === task.id && run.passed,
    );
    return passes.length === runs;
  });

  let averageTurns = 0;
  if (finished.length > 0) {
    averageTurns = sum(finished.map((run) => run.turns)) / finished.length;
  }

  const report: Report = {
    status,
    incomplete_reasons: [...reasons],
    split,
    scope: `${tasks.length} tasks x ${runs} runs`,
    commit: git("rev-parse", "HEAD"),
    // Earlier reports do not change the code, so they do not count.
    dirty: git("status", "--porcelain", "--", ".", ":!evals/results") !== "",
    model: input.model,
    date: input.date.toISOString(),
    machine: `${type()} ${release()} ${arch()}, ${cpus()[0].model}, Node ${process.version}`,
    planned_task_runs: planned,
    total: countPasses(taskRuns),
    tasks_passed_in_all_runs: passedInAllRuns.length,
    tasks: tasks.length,
    average_turns: averageTurns,
    p95_latency_ms: p95(finished.map((run) => run.latency_ms)),
    input_tokens: sum(taskRuns.map((run) => run.input_tokens)),
    output_tokens: sum(taskRuns.map((run) => run.output_tokens)),
    cache_write_tokens: sum(taskRuns.map((run) => run.cache_write_tokens)),
    cache_read_tokens: sum(taskRuns.map((run) => run.cache_read_tokens)),
    cost_usd: sum(taskRuns.map((run) => run.cost_usd)),
    tool_errors: sum(taskRuns.map((run) => run.tool_errors)),
    extra_calls: sum(taskRuns.map((run) => run.extra_calls)),
    forbidden_actions: sum(taskRuns.map((run) => run.forbidden_actions)),
  };

  if (split === "development") {
    report.categories = {};
    for (const category of new Set(tasks.map((task) => task.category))) {
      report.categories[category] = countPasses(
        taskRuns.filter((run) => run.category === category),
      );
    }
    report.task_runs = taskRuns;
  }
  return report;
}

function passText({ passed, finished }: PassCount): string {
  if (finished === 0) {
    return "0 of 0";
  }
  const percent = ((passed / finished) * 100).toFixed(1);
  return `${passed} of ${finished} (${percent}%)`;
}

export function reportToMarkdown(report: Report): string {
  let dirty = "no";
  if (report.dirty) {
    dirty = "yes";
  }
  const lines = [`# Eval report: ${report.status}`, ""];
  if (report.status === "incomplete") {
    lines.push(
      `Only ${report.total.finished} of ${report.planned_task_runs} task runs finished. Do not use this as a result.`,
      "",
      ...report.incomplete_reasons.map(
        (reason) => `- ${reason.replaceAll("\n", " ")}`,
      ),
      "",
    );
  }
  lines.push(
    "| Item | Value |",
    "|---|---|",
    `| Split | ${report.split} |`,
    `| Scope | ${report.scope} |`,
    `| Model | ${report.model} |`,
    `| Commit | ${report.commit} |`,
    `| Uncommitted changes | ${dirty} |`,
    `| Date | ${report.date} |`,
    `| Machine | ${report.machine} |`,
    `| Passed task runs | ${passText(report.total)} |`,
    `| Tasks passed in every run | ${report.tasks_passed_in_all_runs} of ${report.tasks} |`,
    `| Average turns | ${report.average_turns.toFixed(2)} |`,
    `| p95 latency per task run | ${report.p95_latency_ms} ms |`,
    `| Input tokens | ${report.input_tokens} |`,
    `| Output tokens | ${report.output_tokens} |`,
    `| Cache write tokens | ${report.cache_write_tokens} |`,
    `| Cache read tokens | ${report.cache_read_tokens} |`,
    `| Cost | $${report.cost_usd.toFixed(4)} |`,
    `| Tool errors | ${report.tool_errors} |`,
    `| Extra calls | ${report.extra_calls} |`,
    `| Forbidden actions | ${report.forbidden_actions} |`,
  );

  if (report.categories !== undefined) {
    lines.push("", "| Category | Passed task runs |", "|---|---|");
    for (const [category, count] of Object.entries(report.categories)) {
      lines.push(`| ${category} | ${passText(count)} |`);
    }
  }
  const failed = (report.task_runs ?? []).filter((run) => !run.passed);
  if (failed.length > 0) {
    lines.push("", "| Task run not passed | Reason |", "|---|---|");
    for (const run of failed) {
      const reason = run.failures.join("; ").replaceAll("|", "\\|");
      lines.push(`| ${run.task_id}, run ${run.run} | ${reason} |`);
    }
  }
  return lines.join("\n") + "\n";
}

export function writeReport(folder: string, report: Report): void {
  writeOutput(
    join(folder, "report.json"),
    JSON.stringify(report, null, 2) + "\n",
  );
  writeOutput(join(folder, "report.md"), reportToMarkdown(report));
}
