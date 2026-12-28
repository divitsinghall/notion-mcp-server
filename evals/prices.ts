/** US dollars per million tokens. */
export interface Price {
  input: number;
  output: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
  cacheRead: number;
}

export interface ModelPrices {
  standard: Price;
  /** Used for the whole request when its prompt is over the threshold. */
  longPrompt: Price;
  longPromptThreshold: number;
}

export const PRICES_SOURCE =
  "https://platform.claude.com/docs/en/about-claude/pricing";
export const PRICES_DATE = "2026-12-27";

export const PRICES: Record<string, ModelPrices> = {
  "claude-haiku-5-5": {
    standard: {
      input: 0.1,
      output: 0.5,
      cacheWrite5m: 0.125,
      cacheWrite1h: 0.2,
      cacheRead: 0.01,
    },
    longPrompt: {
      input: 0.5,
      output: 2.5,
      cacheWrite5m: 0.625,
      cacheWrite1h: 1,
      cacheRead: 0.05,
    },
    longPromptThreshold: 100_000,
  },
};

/** Extra charge when a request runs only in the US. */
export const US_ONLY_MULTIPLIER = 1.1;
