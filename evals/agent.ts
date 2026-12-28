import type Anthropic from "@anthropic-ai/sdk";
import { MAX_TOKENS, MAX_TURNS, SYSTEM_PROMPT } from "./config.js";
import type { Session } from "./session.js";

/** Sends one request to the model. Tests pass a scripted version. */
export type SendMessage = (
  params: Anthropic.MessageCreateParamsNonStreaming,
) => Promise<Anthropic.Message>;

/** Thrown before a request that could cost more than the budget allows. */
export class BudgetError extends Error {}

export interface ToolCall {
  name: string;
  args: Record<string, unknown>;
  result: string;
  isError: boolean;
}

export interface AgentResult {
  /**
   * "end_turn" means the model finished. Other values are the API's stop
   * reasons, or "turn_limit", "budget" or "infrastructure_error".
   */
  stopReason: string;
  /** Details for "budget" and "infrastructure_error". */
  error?: string;
  answer: string;
  toolCalls: ToolCall[];
  usage: Anthropic.Usage[];
  messages: Anthropic.MessageParam[];
}

function getText(content: Anthropic.ContentBlock[]): string {
  const texts: string[] = [];
  for (const block of content) {
    if (block.type === "text") {
      texts.push(block.text);
    }
  }
  return texts.join("\n");
}

async function callTool(
  session: Session,
  block: Anthropic.ToolUseBlock,
): Promise<ToolCall> {
  const args = block.input as Record<string, unknown>;
  // The server reports its own errors in the result. This throws only if the
  // server stopped or did not answer.
  const result = await session.mcp.callTool({
    name: block.name,
    arguments: args,
  });
  const content = result.content as { type: string; text: string }[];
  return {
    name: block.name,
    args,
    result: content.map((item) => item.text).join("\n"),
    isError: result.isError === true,
  };
}

/** Runs the model with the tools until it answers or reaches a limit. */
export async function runAgent(
  session: Session,
  send: SendMessage,
  model: string,
  prompt: string,
): Promise<AgentResult> {
  const run: AgentResult = {
    stopReason: "turn_limit",
    answer: "",
    toolCalls: [],
    usage: [],
    messages: [{ role: "user", content: prompt }],
  };

  try {
    const { tools } = await session.mcp.listTools();
    for (let turn = 1; turn <= MAX_TURNS; turn += 1) {
      const response = await send({
        model,
        max_tokens: MAX_TOKENS,
        system: SYSTEM_PROMPT,
        tools: tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          input_schema: tool.inputSchema,
        })),
        // A copy, because the list grows after each turn.
        messages: [...run.messages],
      });
      run.usage.push(response.usage);
      run.messages.push({ role: "assistant", content: response.content });

      if (response.stop_reason !== "tool_use") {
        run.stopReason = response.stop_reason ?? "unknown";
        run.answer = getText(response.content);
        return run;
      }
      if (turn === MAX_TURNS) {
        // The model could not see the results, so do not run these calls.
        return run;
      }

      const results: Anthropic.ToolResultBlockParam[] = [];
      for (const block of response.content) {
        if (block.type !== "tool_use") {
          continue;
        }
        const call = await callTool(session, block);
        run.toolCalls.push(call);
        results.push({
          type: "tool_result",
          tool_use_id: block.id,
          content: call.result,
          is_error: call.isError,
        });
      }
      run.messages.push({ role: "user", content: results });
    }
  } catch (error) {
    if (error instanceof BudgetError) {
      run.stopReason = "budget";
      run.error = error.message;
    } else {
      // The SDK has already retried, so this says nothing about the tools.
      run.stopReason = "infrastructure_error";
      run.error = (await session.explain(error)).message;
    }
  }
  return run;
}
