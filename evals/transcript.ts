import type { AgentResult } from "./agent.js";
import type { CreatedPage } from "./fixtures/fake-notion.js";
import type { TaskRun } from "./runner.js";
import type { Task } from "./task.js";

// Four backticks, because tool results can contain a normal code block.
const FENCE = "````";

function codeBlock(text: string): string {
  return `${FENCE}\n${text}\n${FENCE}`;
}

/** Writes one task run in a form that is easy to read by hand. */
export function transcriptToMarkdown(
  task: Task,
  taskRun: TaskRun,
  result: AgentResult,
  pages: CreatedPage[],
): string {
  let outcome = "failed";
  if (taskRun.passed) {
    outcome = "passed";
  } else if (!taskRun.finished) {
    outcome = "not finished";
  }

  const parts = [
    `# ${task.id}, run ${taskRun.run}: ${outcome}`,
    `Stop reason: ${taskRun.stop_reason}`,
  ];
  for (const failure of taskRun.failures) {
    parts.push(`- ${failure}`);
  }
  if (result.error !== undefined) {
    parts.push(codeBlock(result.error));
  }

  for (const message of result.messages) {
    if (typeof message.content === "string") {
      parts.push(`## ${message.role}`, message.content);
      continue;
    }
    for (const block of message.content) {
      if (block.type === "text") {
        parts.push(`## ${message.role}`, block.text);
      } else if (block.type === "thinking" && block.thinking !== "") {
        parts.push("## thinking", block.thinking);
      } else if (block.type === "tool_use") {
        const args = JSON.stringify(block.input, null, 2);
        parts.push(`## call ${block.name}`, codeBlock(args));
      } else if (block.type === "tool_result") {
        let title = "## result";
        if (block.is_error) {
          title = "## result (error)";
        }
        parts.push(title, codeBlock(String(block.content)));
      }
    }
  }

  if (pages.length > 0) {
    parts.push("## created pages", codeBlock(JSON.stringify(pages, null, 2)));
  }
  return parts.join("\n\n") + "\n";
}
