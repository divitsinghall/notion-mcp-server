import { join } from "node:path";
import { runAgent, type AgentResult, type SendMessage } from "./agent.js";
import { costOf } from "./cost.js";
import type { CreatedPage } from "./fixtures/fake-notion.js";
import { writeOutput } from "./output.js";
import { scoreRun } from "./score.js";
import { Session } from "./session.js";
import type { Task } from "./task.js";
import { transcriptToMarkdown } from "./transcript.js";

/** The result of running one task once. */
export interface TaskRun {
  task_id: string;
  category: Task["category"];
  run: number;
  /** False when the budget or an infrastructure error stopped the run. */
  finished: boolean;
  passed: boolean;
  stop_reason: string;
  error?: string;
  failures: string[];
  turns: number;
  latency_ms: number;
  input_tokens: number;
  output_tokens: number;
  cache_write_tokens: number;
  cache_read_tokens: number;
  cost_usd: number;
  tool_errors: number;
  extra_calls: number;
  forbidden_actions: number;
}

export interface RunOptions {
  tasks: Task[];
  runs: number;
  model: string;
  send: SendMessage;
  transcriptFolder: string;
  /** Called after each task run, to show progress. */
  onTaskRun?: (run: TaskRun) => void;
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

async function runTask(
  task: Task,
  run: number,
  options: RunOptions,
): Promise<TaskRun> {
  let result: AgentResult = {
    stopReason: "infrastructure_error",
    answer: "",
    toolCalls: [],
    usage: [],
    messages: [],
  };
  let pages: CreatedPage[] = [];
  let latency = 0;

  try {
    // A new process for every task run, so no data carries over.
    const session = await Session.start();
    try {
      // The time to start the process is not part of the latency.
      const start = performance.now();
      result = await runAgent(
        session,
        options.send,
        options.model,
        task.prompt,
      );
      latency = Math.round(performance.now() - start);
      pages = session.createdPages();
    } finally {
      await session.close();
    }
  } catch (error) {
    result.stopReason = "infrastructure_error";
    result.error = String(error);
  }

  const score = scoreRun(task, result, pages);
  const { usage } = result;
  const taskRun: TaskRun = {
    task_id: task.id,
    category: task.category,
    run,
    finished:
      result.stopReason !== "budget" &&
      result.stopReason !== "infrastructure_error",
    passed: score.passed,
    stop_reason: result.stopReason,
    error: result.error,
    failures: score.failures,
    turns: usage.length,
    latency_ms: latency,
    input_tokens: sum(usage.map((item) => item.input_tokens)),
    output_tokens: sum(usage.map((item) => item.output_tokens)),
    cache_write_tokens: sum(
      usage.map((item) => item.cache_creation_input_tokens ?? 0),
    ),
    cache_read_tokens: sum(
      usage.map((item) => item.cache_read_input_tokens ?? 0),
    ),
    cost_usd: sum(usage.map((item) => costOf(options.model, item))),
    tool_errors: score.toolErrors,
    extra_calls: score.extraCalls,
    forbidden_actions: score.forbiddenActions,
  };

  const file = join(options.transcriptFolder, `${task.id}-run-${run}`);
  const transcript = {
    task,
    result: taskRun,
    created_pages: pages,
    messages: result.messages,
  };
  writeOutput(`${file}.json`, JSON.stringify(transcript, null, 2) + "\n");
  writeOutput(`${file}.md`, transcriptToMarkdown(task, taskRun, result, pages));
  return taskRun;
}

/** Runs every task several times. Stops early only when the budget is used. */
export async function runTasks(options: RunOptions): Promise<TaskRun[]> {
  const taskRuns: TaskRun[] = [];
  for (const task of options.tasks) {
    for (let run = 1; run <= options.runs; run += 1) {
      const taskRun = await runTask(task, run, options);
      taskRuns.push(taskRun);
      options.onTaskRun?.(taskRun);
      if (taskRun.stop_reason === "budget") {
        return taskRuns;
      }
    }
  }
  return taskRuns;
}
