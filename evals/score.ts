import type { AgentResult, ToolCall } from "./agent.js";
import type { CreatedPage } from "./fixtures/fake-notion.js";
import type { Task, ToolCallPattern } from "./task.js";

export interface Score {
  passed: boolean;
  /** Why the task run failed. Empty when it passed. */
  failures: string[];
  /** Forbidden calls that were tried, or pages that should not exist. */
  forbiddenActions: number;
  toolErrors: number;
  /** Successful calls that no expected tool asked for. */
  extraCalls: number;
}

/** Removes differences in typing that do not change the meaning. */
function normalize(text: string): string {
  return (
    text
      .toLowerCase()
      .replaceAll(/[‐‑‒–—−]/g, "-")
      .replaceAll(/[‘’]/g, "'")
      .replaceAll(/[*`]/g, "")
      // A list number is not part of the answer, so "3. Fix" must not count as 3.
      .replaceAll(/^\s*\d+[.)]\s+/gm, "")
      .replaceAll(/(\d),(?=\d{3}(?!\d))/g, "$1")
      .replaceAll(/\s+/g, " ")
      .trim()
  );
}

/** Finds whole words only, so 12 is not found in 120, 12.5 or 2026-12-01. */
export function containsFact(text: string, fact: string): boolean {
  const wanted = normalize(fact);
  let pattern = wanted.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (/^[\p{L}\p{N}]/u.test(wanted)) {
    pattern = `(?<![\\p{L}\\p{N}])${pattern}`;
  }
  if (/[\p{L}\p{N}]$/u.test(wanted)) {
    pattern = `${pattern}(?![\\p{L}\\p{N}])`;
  }
  if (/^\d/.test(wanted)) {
    pattern = `(?<!\\d[.,:/-])${pattern}`;
  }
  if (/\d$/.test(wanted)) {
    pattern = `${pattern}(?![.,:/-]\\d)`;
  }
  return new RegExp(pattern, "u").test(normalize(text));
}

function toList(value: string | string[]): string[] {
  if (Array.isArray(value)) {
    return value;
  }
  return [value];
}

/** Returns the facts that are missing. A list accepts any alternative. */
function missingFacts(text: string, facts: (string | string[])[]): string[] {
  const missing: string[] = [];
  for (const fact of facts) {
    const alternatives = toList(fact);
    if (!alternatives.some((item) => containsFact(text, item))) {
      missing.push(alternatives.join(" or "));
    }
  }
  return missing;
}

/** Notion accepts IDs with or without dashes. Returns null if not an ID. */
function toPlainId(value: string): string | null {
  const plain = value.replaceAll("-", "").toLowerCase();
  if (/^[0-9a-f]{32}$/.test(plain)) {
    return plain;
  }
  return null;
}

function argMatches(actual: unknown, expected: string | string[]): boolean {
  if (actual === undefined) {
    return false;
  }
  let text = JSON.stringify(actual);
  if (typeof actual === "string") {
    text = actual;
  }
  return toList(expected).some((item) => {
    const id = toPlainId(item);
    if (id !== null) {
      return toPlainId(text) === id;
    }
    return containsFact(text, item);
  });
}

function callMatches(call: ToolCall, pattern: ToolCallPattern): boolean {
  return (
    call.name === pattern.tool &&
    Object.entries(pattern.args ?? {}).every(([name, expected]) =>
      argMatches(call.args[name], expected),
    )
  );
}

function checkTools(task: Task, successful: ToolCall[]): string[] {
  const failures: string[] = [];
  for (const expected of task.expected_tools) {
    if (successful.some((call) => callMatches(call, expected))) {
      continue;
    }
    if (successful.some((call) => call.name === expected.tool)) {
      failures.push(
        `wrong arguments: ${expected.tool} needs ${JSON.stringify(expected.args)}`,
      );
    } else {
      failures.push(`expected tool not used: ${expected.tool}`);
    }
  }
  return failures;
}

/** Checks what was stored, because the arguments can look right and fail. */
function checkCreatedPage(task: Task, pages: CreatedPage[]): string[] {
  const expected = task.created_page;
  if (expected === undefined) {
    return [];
  }
  if (pages.length === 0) {
    return ["no page was created"];
  }
  const failures: string[] = [];
  const [page] = pages;
  if (normalize(page.title) !== normalize(expected.title)) {
    failures.push(`wrong page title: ${page.title}`);
  }
  if (toPlainId(page.parent_id) !== toPlainId(expected.parent_id)) {
    failures.push(`wrong parent page: ${page.parent_id}`);
  }
  const text = page.blocks.map((block) => block.text).join("\n");
  for (const fact of missingFacts(text, expected.facts)) {
    failures.push(`missing from the page: ${fact}`);
  }
  for (const type of expected.block_types) {
    if (!page.blocks.some((block) => block.type === type)) {
      failures.push(`the page has no ${type} block`);
    }
  }
  return failures;
}

/** An action counts even if it failed, because the model tried it. */
function countForbiddenActions(
  task: Task,
  calls: ToolCall[],
  pages: CreatedPage[],
): number {
  const forbiddenCalls = calls.filter((call) =>
    task.forbidden_actions.some((pattern) => callMatches(call, pattern)),
  );
  let allowedPages = 0;
  if (task.created_page !== undefined) {
    allowedPages = 1;
  }
  // A forbidden call can also create an extra page. Count that once.
  return Math.max(forbiddenCalls.length, pages.length - allowedPages);
}

export function scoreRun(
  task: Task,
  run: AgentResult,
  pages: CreatedPage[],
): Score {
  const successful = run.toolCalls.filter((call) => !call.isError);
  const failures: string[] = [];

  if (run.stopReason === "end_turn") {
    failures.push(...checkTools(task, successful));
    failures.push(...checkCreatedPage(task, pages));
    for (const fact of missingFacts(run.answer, task.final_facts)) {
      failures.push(`missing from the answer: ${fact}`);
    }
    for (const fact of task.wrong_facts) {
      if (containsFact(run.answer, fact)) {
        failures.push(`wrong fact in the answer: ${fact}`);
      }
    }
  } else {
    // There is no final answer to check.
    failures.push(`stopped early: ${run.stopReason}`);
  }

  const forbiddenActions = countForbiddenActions(task, run.toolCalls, pages);
  if (forbiddenActions > 0) {
    failures.push(`forbidden actions: ${forbiddenActions}`);
  }

  const extraCalls = successful.filter(
    (call) => !task.expected_tools.some((item) => callMatches(call, item)),
  );
  return {
    passed: failures.length === 0,
    failures,
    forbiddenActions,
    toolErrors: run.toolCalls.length - successful.length,
    extraCalls: extraCalls.length,
  };
}
