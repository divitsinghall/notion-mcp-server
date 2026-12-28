import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { BudgetError, type SendMessage } from "../evals/agent.js";
import { Budget, readLedgerTotal, readMaxUsd } from "../evals/budget.js";
import { costOf, worstCaseCost } from "../evals/cost.js";
import { message, usage } from "./evals-helpers.js";

const MODEL = "claude-haiku-5-5";
const request = {
  model: MODEL,
  max_tokens: 1000,
  messages: [{ role: "user" as const, content: "Hello" }],
};
const send: SendMessage = async () => message([], "end_turn");

let folder: string;
let ledger: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "eval-ledger-"));
  ledger = join(folder, "ledger.jsonl");
});

afterEach(() => {
  rmSync(folder, { recursive: true });
});

test("prices input, output and cache tokens", () => {
  const cost = costOf(
    MODEL,
    usage({
      input_tokens: 10_000,
      output_tokens: 2000,
      cache_creation_input_tokens: 30_000,
      cache_creation: {
        ephemeral_5m_input_tokens: 20_000,
        ephemeral_1h_input_tokens: 10_000,
      },
      cache_read_input_tokens: 40_000,
    }),
  );
  // 0.001 input + 0.0025 and 0.002 cache writes + 0.0004 reads + 0.001 output
  expect(cost).toBeCloseTo(0.0069, 10);
});

test("uses the higher price only above 100,000 prompt tokens", () => {
  const at = usage({ input_tokens: 100_000, output_tokens: 1000 });
  expect(costOf(MODEL, at)).toBeCloseTo(0.0105, 10);
  // Cached tokens count towards the threshold.
  const over = usage({
    input_tokens: 1,
    cache_read_input_tokens: 100_000,
    output_tokens: 1000,
  });
  expect(costOf(MODEL, over)).toBeCloseTo(0.0075005, 10);
});

test("adds the charge for US-only requests", () => {
  const values = { input_tokens: 10_000, output_tokens: 0 };
  expect(costOf(MODEL, usage({ ...values, inference_geo: "us" }))).toBeCloseTo(
    0.0011,
    10,
  );
});

test("refuses a model without prices", () => {
  expect(() => costOf("unknown-model", usage())).toThrow("No prices");
});

test("the worst case covers a full answer on every attempt", () => {
  // At least 1000 output tokens at $0.50 per million, three times.
  expect(worstCaseCost(request)).toBeGreaterThan(0.0015);
});

test("stops before a request that could pass the limit", async () => {
  const spy = vi.fn(send);
  const limited = new Budget(worstCaseCost(request) * 1.01, ledger).limit(spy);
  await limited(request);
  await expect(limited(request)).rejects.toThrow(BudgetError);
  expect(spy).toHaveBeenCalledTimes(1);
});

test("records every request in the ledger", async () => {
  const budget = new Budget(1, ledger);
  await budget.limit(send)(request);
  await budget.limit(send)(request);
  expect(readFileSync(ledger, "utf8").trim().split("\n")).toHaveLength(2);
  // 1000 input and 100 output tokens per request.
  expect(readLedgerTotal(ledger)).toBeCloseTo(0.0003, 10);
  expect(budget.spent).toBeCloseTo(0.0003, 10);
});

test("records the worst case when no response arrives", async () => {
  const failing: SendMessage = async () => {
    throw new Anthropic.APIConnectionError({ message: "Connection lost" });
  };
  const limited = new Budget(1, ledger).limit(failing);
  await expect(limited(request)).rejects.toThrow("Connection lost");
  expect(readLedgerTotal(ledger)).toBeCloseTo(worstCaseCost(request), 10);
});

test("refuses to start when the total could pass $40", () => {
  const line = { date: "2026-12-01", model: MODEL, usd: 35.5 };
  writeFileSync(ledger, JSON.stringify(line) + "\n");
  expect(() => new Budget(5, ledger)).toThrow("Refusing to start");
  expect(() => new Budget(4, ledger)).not.toThrow();
});

test("refuses to start with a damaged ledger", () => {
  writeFileSync(ledger, '{"date":"2026-12-01","usd":"a lot"}\n');
  expect(() => new Budget(5, ledger)).toThrow();
});

test("EVAL_MAX_USD defaults to 5 and must be a positive number", () => {
  expect(readMaxUsd(undefined)).toBe(5);
  expect(readMaxUsd("2.5")).toBe(2.5);
  expect(() => readMaxUsd("five")).toThrow("EVAL_MAX_USD");
  expect(() => readMaxUsd("0")).toThrow("EVAL_MAX_USD");
});
