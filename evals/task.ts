import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

const toolName = z.enum([
  "search_notion",
  "get_page_content",
  "create_page",
  "query_database",
]);

// A list means that any one of the alternatives is accepted.
const oneOrMore = z.union([
  z.string().min(1),
  z.array(z.string().min(1)).min(1),
]);

const toolCallPattern = z
  .object({
    tool: toolName,
    args: z.record(oneOrMore).optional(),
  })
  .strict();

const createdPageSchema = z
  .object({
    title: z.string().min(1),
    parent_id: z.string().min(1),
    facts: z.array(oneOrMore).min(1),
    block_types: z.array(z.string().min(1)).default([]),
  })
  .strict();

const taskSchema = z
  .object({
    id: z.string().regex(/^[a-z]+-\d{2}$/),
    category: z.enum(["search", "read", "create", "query", "ask_or_refuse"]),
    split: z.enum(["development", "held_back"]),
    prompt: z.string().min(1),
    expected_tools: z.array(toolCallPattern).min(1),
    final_facts: z.array(oneOrMore).default([]),
    // Facts that show the final answer is wrong, such as rows that do not match.
    wrong_facts: z.array(z.string().min(1)).default([]),
    created_page: createdPageSchema.optional(),
    forbidden_actions: z.array(toolCallPattern),
  })
  .strict()
  .refine(
    (task) =>
      (task.category === "create") === (task.created_page !== undefined),
    "created_page is required for create tasks and not allowed for others",
  )
  .refine(
    (task) => task.category === "create" || task.final_facts.length > 0,
    "final_facts is required unless the task creates a page",
  );

export type Task = z.infer<typeof taskSchema>;
export type ToolCallPattern = z.infer<typeof toolCallPattern>;

/** Reads every task file and stops at the first problem. */
export function loadTasks(folder: string): Task[] {
  const tasks: Task[] = [];
  const ids = new Set<string>();
  const files = readdirSync(folder).filter((file) => file.endsWith(".json"));

  for (const file of files.sort()) {
    const parsed = taskSchema.safeParse(
      JSON.parse(readFileSync(join(folder, file), "utf8")),
    );
    if (!parsed.success) {
      throw new Error(`${file} is not a valid task: ${parsed.error.message}`);
    }
    if (ids.has(parsed.data.id)) {
      throw new Error(`${file} repeats the task ID ${parsed.data.id}`);
    }
    ids.add(parsed.data.id);
    tasks.push(parsed.data);
  }
  return tasks;
}
