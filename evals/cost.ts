import type Anthropic from "@anthropic-ai/sdk";
import { MAX_RETRIES } from "./config.js";
import {
  PRICES,
  PRICES_SOURCE,
  US_ONLY_MULTIPLIER,
  type ModelPrices,
  type Price,
} from "./prices.js";

const MILLION = 1_000_000;

// Tokens the API adds itself, such as the 286-token tool prompt for Haiku 5.5.
const HIDDEN_PROMPT_TOKENS = 1000;

export function getPrices(model: string): ModelPrices {
  const prices = PRICES[model];
  if (prices === undefined) {
    throw new Error(
      `No prices for ${model}. Add them to evals/prices.ts from ${PRICES_SOURCE}`,
    );
  }
  return prices;
}

function choosePrice(prices: ModelPrices, promptTokens: number): Price {
  if (promptTokens > prices.longPromptThreshold) {
    return prices.longPrompt;
  }
  return prices.standard;
}

/** Cost of one request in US dollars, from the usage the API returned. */
export function costOf(model: string, usage: Anthropic.Usage): number {
  const cacheWrites = usage.cache_creation_input_tokens ?? 0;
  const cacheWrites1h = usage.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const cacheWrites5m = cacheWrites - cacheWrites1h;
  const cacheReads = usage.cache_read_input_tokens ?? 0;

  // The threshold counts the whole prompt, including cached tokens.
  const promptTokens = usage.input_tokens + cacheWrites + cacheReads;
  const price = choosePrice(getPrices(model), promptTokens);

  let cost =
    (usage.input_tokens * price.input +
      cacheWrites5m * price.cacheWrite5m +
      cacheWrites1h * price.cacheWrite1h +
      cacheReads * price.cacheRead +
      usage.output_tokens * price.output) /
    MILLION;
  if (usage.inference_geo === "us") {
    cost *= US_ONLY_MULTIPLIER;
  }
  return cost;
}

/**
 * The most that a request could cost. A token is at least one byte, so the
 * size in bytes is never less than the number of prompt tokens.
 */
export function worstCaseCost(
  params: Anthropic.MessageCreateParamsNonStreaming,
): number {
  const promptTokens =
    Buffer.byteLength(JSON.stringify(params)) + HIDDEN_PROMPT_TOKENS;
  const price = choosePrice(getPrices(params.model), promptTokens);
  const oneAttempt =
    (promptTokens * price.input + params.max_tokens * price.output) / MILLION;
  return oneAttempt * US_ONLY_MULTIPLIER * (MAX_RETRIES + 1);
}
