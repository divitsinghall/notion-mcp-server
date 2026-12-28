import { readFileSync } from "node:fs";

/** Used unless EVAL_MODEL is set. */
export const DEFAULT_MODEL = "claude-haiku-5-5";

export const MAX_TURNS = 8;

// Thinking counts towards this limit, so it is higher than the answers need.
export const MAX_TOKENS = 8192;

export const SYSTEM_PROMPT = readFileSync(
  new URL("./system-prompt.txt", import.meta.url),
  "utf8",
).trim();
