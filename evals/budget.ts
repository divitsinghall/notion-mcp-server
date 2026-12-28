import { appendFileSync, existsSync, readFileSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { BudgetError, type SendMessage } from "./agent.js";
import { DEFAULT_MAX_USD, TOTAL_MAX_USD } from "./config.js";
import { costOf, worstCaseCost } from "./cost.js";

const ledgerLine = z.object({
  date: z.string(),
  model: z.string(),
  usd: z.number().nonnegative(),
  note: z.string().optional(),
});

/** Adds up all recorded spending. A damaged ledger stops the run. */
export function readLedgerTotal(file: string): number {
  if (!existsSync(file)) {
    return 0;
  }
  let total = 0;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (line !== "") {
      total += ledgerLine.parse(JSON.parse(line)).usd;
    }
  }
  return total;
}

export function readMaxUsd(value: string | undefined): number {
  if (value === undefined || value === "") {
    return DEFAULT_MAX_USD;
  }
  const maxUsd = Number(value);
  if (!Number.isFinite(maxUsd) || maxUsd <= 0) {
    throw new Error("EVAL_MAX_USD must be a number above 0");
  }
  return maxUsd;
}

/** Checks every request against the limit and records what it cost. */
export class Budget {
  spent = 0;

  constructor(
    private readonly maxUsd: number,
    private readonly ledgerFile: string,
  ) {
    const total = readLedgerTotal(ledgerFile);
    if (total + maxUsd > TOTAL_MAX_USD) {
      throw new Error(
        `Refusing to start: $${total.toFixed(2)} is already spent, and this run may spend $${maxUsd}. The total limit is $${TOTAL_MAX_USD}. A lower EVAL_MAX_USD may fit.`,
      );
    }
  }

  private record(model: string, usd: number, note?: string): void {
    this.spent += usd;
    // One line per request, so a crash does not lose earlier spending.
    const line = { date: new Date().toISOString(), model, usd, note };
    appendFileSync(this.ledgerFile, JSON.stringify(line) + "\n");
  }

  /** Wraps a send function so that it cannot pass the limit. */
  limit(send: SendMessage): SendMessage {
    return async (params) => {
      const worstCase = worstCaseCost(params);
      if (this.spent + worstCase > this.maxUsd) {
        throw new BudgetError(
          `The next request could cost $${worstCase.toFixed(4)}, and $${this.spent.toFixed(4)} of $${this.maxUsd} is spent`,
        );
      }
      try {
        const response = await send(params);
        this.record(params.model, costOf(params.model, response.usage));
        return response;
      } catch (error) {
        // Without a response, the request may still have been billed.
        if (error instanceof Anthropic.APIConnectionError) {
          this.record(params.model, worstCase, "no response, worst case");
        }
        throw error;
      }
    };
  }
}
