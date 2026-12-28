import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import { readMaxUsd } from "./budget.js";
import { DEFAULT_MODEL, MAX_RETRIES } from "./config.js";
import { readOptions, runEvals } from "./evals.js";
import { loadTasks } from "./task.js";

// This command calls the paid API. The tests use runEvals with a fake model.

try {
  const options = readOptions(process.argv.slice(2));
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error("Set ANTHROPIC_API_KEY in .env to run the evals");
  }
  const client = new Anthropic({ apiKey, maxRetries: MAX_RETRIES });

  const report = await runEvals(options, {
    tasks: loadTasks(fileURLToPath(new URL("./tasks", import.meta.url))),
    model: process.env.EVAL_MODEL || DEFAULT_MODEL,
    maxUsd: readMaxUsd(process.env.EVAL_MAX_USD),
    send: (params) => client.messages.create(params),
    folder: fileURLToPath(new URL(".", import.meta.url)),
    print: (line) => console.error(line),
  });
  if (report.status === "incomplete") {
    process.exitCode = 1;
  }
} catch (error) {
  if (error instanceof Error) {
    console.error(error.message);
  } else {
    console.error(error);
  }
  process.exitCode = 1;
}
