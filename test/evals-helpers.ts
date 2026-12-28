import type Anthropic from "@anthropic-ai/sdk";
import type { SendMessage } from "../evals/agent.js";

/** One turn of a scripted model: a tool call or the final answer. */
export type Step =
  { tool: string; args: Record<string, unknown> } | { answer: string };

export function usage(values: Partial<Anthropic.Usage> = {}): Anthropic.Usage {
  return {
    input_tokens: 1000,
    output_tokens: 100,
    cache_creation: null,
    cache_creation_input_tokens: null,
    cache_read_input_tokens: null,
    inference_geo: null,
    output_tokens_details: null,
    server_tool_use: null,
    service_tier: "standard",
    speed: null,
    ...values,
  };
}

export function message(
  content: unknown[],
  stopReason: Anthropic.StopReason,
): Anthropic.Message {
  return {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: "claude-haiku-5-5",
    container: null,
    diagnostics: null,
    content: content as Anthropic.ContentBlock[],
    stop_reason: stopReason,
    stop_details: null,
    stop_sequence: null,
    usage: usage(),
  };
}

function toMessage(step: Step, index: number): Anthropic.Message {
  if ("answer" in step) {
    return message([{ type: "text", text: step.answer }], "end_turn");
  }
  const block = {
    type: "tool_use",
    id: `toolu_${index}`,
    name: step.tool,
    input: step.args,
  };
  return message([block], "tool_use");
}

/** A fake model that plays the steps in order, then repeats the last one. */
export function scriptedModel(steps: Step[]): SendMessage {
  return async ({ messages }) => {
    // Each turn adds two messages, so every new task run starts at step 0.
    const turn = (messages.length - 1) / 2;
    return toMessage(steps[Math.min(turn, steps.length - 1)], turn);
  };
}
