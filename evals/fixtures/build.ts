import { createHash } from "node:crypto";

/** A block as the fake stores it. `content` is what Notion puts under the type name. */
export interface StoredBlock {
  id: string;
  type: string;
  content: Record<string, unknown>;
  children: StoredBlock[];
}

export type PropertyType =
  | "title"
  | "rich_text"
  | "number"
  | "checkbox"
  | "select"
  | "status"
  | "multi_select"
  | "date";

export type PropertyValue = string | number | boolean | string[] | null;

export interface PropertySchema {
  type: PropertyType;
  options?: string[];
}

export type Schema = Record<string, PropertySchema>;

export type Parent =
  | { type: "workspace"; workspace: true }
  | { type: "page_id"; page_id: string }
  | { type: "data_source_id"; data_source_id: string; database_id: string };

export interface StoredPage {
  id: string;
  title: string;
  parent: Parent;
  lastEdited: string;
  /** False for a page that is not shared with the integration. */
  shared: boolean;
  blocks: StoredBlock[];
  /** Only for rows of a data source. */
  values?: Record<string, PropertyValue>;
}

export interface StoredDataSource {
  id: string;
  name: string;
  databaseId: string;
  lastEdited: string;
  schema: Schema;
}

export interface StoredDatabase {
  id: string;
  title: string;
  parentPageId: string;
  lastEdited: string;
}

export interface Workspace {
  pages: StoredPage[];
  databases: StoredDatabase[];
  dataSources: StoredDataSource[];
}

/** Makes an ID that looks real and is the same in every run. */
export function idFor(name: string): string {
  const hex = createHash("sha256").update(name).digest("hex");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join("-");
}

export function richText(
  text: string,
  bold = false,
  url: string | null = null,
) {
  let link: { url: string } | null = null;
  if (url !== null) {
    link = { url };
  }
  return {
    type: "text" as const,
    text: { content: text, link },
    plain_text: text,
    href: url,
    annotations: {
      bold,
      italic: false,
      strikethrough: false,
      underline: false,
      code: false,
      color: "default" as const,
    },
  };
}

export type RichText = ReturnType<typeof richText>;

let blockCount = 0;

export function block(
  type: string,
  content: Record<string, unknown>,
  children: StoredBlock[] = [],
): StoredBlock {
  blockCount += 1;
  return { id: idFor(`block ${blockCount}`), type, content, children };
}

/** A block that holds text, such as a paragraph or a heading. */
export function textBlock(
  type: string,
  text: string | RichText[],
  children: StoredBlock[] = [],
): StoredBlock {
  let pieces: RichText[];
  if (typeof text === "string") {
    pieces = [richText(text)];
  } else {
    pieces = text;
  }
  return block(type, { rich_text: pieces }, children);
}

export function toDo(text: string, checked: boolean): StoredBlock {
  return block("to_do", { rich_text: [richText(text)], checked });
}

export function table(rows: string[][]): StoredBlock {
  const children = rows.map((cells) =>
    block("table_row", { cells: cells.map((cell) => [richText(cell)]) }),
  );
  return block(
    "table",
    {
      table_width: rows[0].length,
      has_column_header: true,
      has_row_header: false,
    },
    children,
  );
}

/** Notion lists a child page as a block with the same ID as the page. */
export function childPage(id: string, title: string): StoredBlock {
  return { id, type: "child_page", content: { title }, children: [] };
}

export function childDatabase(id: string, title: string): StoredBlock {
  return { id, type: "child_database", content: { title }, children: [] };
}
