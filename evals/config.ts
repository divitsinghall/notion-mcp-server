import { readFileSync } from "node:fs";

/** Used unless EVAL_MODEL is set. */
export const DEFAULT_MODEL = "claude-haiku-5-5";

export const DEFAULT_RUNS = 3;

export const MAX_TURNS = 8;

// Thinking counts towards this limit, so it is higher than the answers need.
export const MAX_TOKENS = 8192;

export const SYSTEM_PROMPT = readFileSync(
  new URL("./system-prompt.txt", import.meta.url),
  "utf8",
).trim();

/** The default for EVAL_MAX_USD, the most that one eval run may spend. */
export const DEFAULT_MAX_USD = 5;

/** The most that all eval runs together may spend. */
export const TOTAL_MAX_USD = 40;

// The Anthropic SDK's default. Each retry could be billed.
export const MAX_RETRIES = 2;
