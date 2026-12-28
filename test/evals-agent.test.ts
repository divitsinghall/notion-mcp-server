import Anthropic from "@anthropic-ai/sdk";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { BudgetError, runAgent, type SendMessage } from "../evals/agent.js";
import { SYSTEM_PROMPT } from "../evals/config.js";
import { idFor } from "../evals/fixtures/build.js";
import { Session } from "../evals/session.js";
import { message, scriptedModel } from "./evals-helpers.js";

const MODEL = "claude-haiku-5-5";
let session: Session;

beforeEach(async () => {
  session = await Session.start();
});

afterEach(async () => {
  await session.close();
});

test("sends the server's tools and returns the tool results to the model", async () => {
  const send = vi.fn(
    scriptedModel([
      { tool: "search_notion", args: { query: "travel" } },
      { answer: "Found it." },
    ]),
  );
  const run = await runAgent(session, send, MODEL, "Find the travel page");

  expect(run).toMatchObject({ stopReason: "end_turn", answer: "Found it." });
  expect(run.usage).toHaveLength(2);
  const [first] = send.mock.calls[0];
  expect(first).toMatchObject({ model: MODEL, system: SYSTEM_PROMPT });
  expect(first.tools).toHaveLength(4);
  const [second] = send.mock.calls[1];
  expect(second.messages).toHaveLength(3);
  expect(JSON.stringify(second.messages[2])).toContain("Travel Policy");
});

test("a tool error goes back to the model, which can recover", async () => {
  const run = await runAgent(
    session,
    scriptedModel([
      { tool: "get_page_content", args: { page_id: "travel" } },
      { tool: "get_page_content", args: { page_id: idFor("Travel Policy") } },
      { answer: "$180" },
    ]),
    MODEL,
    "Hotel limit?",
  );
  expect(run.stopReason).toBe("end_turn");
  expect(run.toolCalls.map((call) => call.isError)).toEqual([true, false]);
});

test("stops after 8 turns", async () => {
  const send = vi.fn(
    scriptedModel([{ tool: "search_notion", args: { query: "x" } }]),
  );
  const run = await runAgent(session, send, MODEL, "Loop");
  expect(run.stopReason).toBe("turn_limit");
  expect(send).toHaveBeenCalledTimes(8);
});

test.each(["max_tokens", "refusal"] as const)(
  "records the stop reason %s",
  async (reason) => {
    const send: SendMessage = async () => message([], reason);
    const run = await runAgent(session, send, MODEL, "Hello");
    expect(run.stopReason).toBe(reason);
  },
);

test("an API error is an infrastructure error after the SDK's retries", async () => {
  // The real SDK client with a fake fetch, so the retries are real.
  const fetch = vi.fn(async () =>
    Response.json(
      { type: "error", error: { type: "overloaded_error", message: "Busy" } },
      { status: 529, headers: { "retry-after-ms": "1" } },
    ),
  );
  const client = new Anthropic({ apiKey: "fake-key", fetch });
  const run = await runAgent(
    session,
    (params) => client.messages.create(params),
    MODEL,
    "Hello",
  );
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(run.stopReason).toBe("infrastructure_error");
  expect(run.error).toContain("529");
});

test("a harness error is an infrastructure error, with its reason", async () => {
  const run = await runAgent(
    session,
    scriptedModel([
      { tool: "get_page_content", args: { page_id: idFor("database Tasks") } },
    ]),
    MODEL,
    "Read the database",
  );
  expect(run.stopReason).toBe("infrastructure_error");
  expect(run.error).toContain("HARNESS ERROR");
});

test("a budget stop is not a failure of the model", async () => {
  const send: SendMessage = async () => {
    throw new BudgetError("Too expensive");
  };
  const run = await runAgent(session, send, MODEL, "Hello");
  expect(run).toMatchObject({ stopReason: "budget", error: "Too expensive" });
});
