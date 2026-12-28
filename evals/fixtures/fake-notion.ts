import type {
  DatabaseObjectResponse,
  DataSourceObjectResponse,
  PageObjectResponse,
} from "@notionhq/client";
import {
  block,
  childPage,
  idFor,
  richText,
  type PropertySchema,
  type PropertyValue,
  type RichText,
  type StoredBlock,
  type StoredDatabase,
  type StoredDataSource,
  type StoredPage,
  type Workspace,
} from "./build.js";
import {
  HarnessError,
  NotionApiError,
  notFoundError,
  validationError,
} from "./errors.js";
import { compileFilter } from "./filter.js";

type Body = Record<string, unknown>;

/** A page the model created, in a simple form for the scorer. */
export interface CreatedPage {
  id: string;
  parent_id: string;
  title: string;
  blocks: { type: string; text: string }[];
}

const USER = { object: "user" as const, id: idFor("Fernhollow integration") };
const CREATED_TIME = "2026-01-05T09:00:00.000Z";
// Later than every fixture, so a new page comes first in search results.
const NEW_PAGE_TIME = "2026-11-30T12:00:00.000Z";

// The block types that create_page can send.
const WRITABLE_BLOCKS = [
  "paragraph",
  "heading_1",
  "heading_2",
  "heading_3",
  "bulleted_list_item",
  "numbered_list_item",
  "to_do",
  "quote",
  "code",
  "divider",
];

function sameId(left: string, right: string): boolean {
  const plain = (id: string) => id.replaceAll("-", "").toLowerCase();
  return plain(left) === plain(right);
}

function pageUrl(id: string): string {
  return `https://www.notion.so/${id.replaceAll("-", "")}`;
}

/** Fails on any field the fake would otherwise ignore. */
function checkKeys(body: Body, allowed: string[], endpoint: string): void {
  for (const key of Object.keys(body)) {
    if (!allowed.includes(key)) {
      throw new HarnessError(`${endpoint} does not support "${key}"`);
    }
  }
}

function propertyId(name: string, schema: PropertySchema): string {
  if (schema.type === "title") {
    return "title";
  }
  return idFor(`property ${name}`).slice(0, 4);
}

function option(name: string) {
  return { id: idFor(`option ${name}`), name, color: "default" };
}

function propertyResponse(
  name: string,
  schema: PropertySchema,
  value: PropertyValue,
): Body {
  const { type } = schema;
  let content: unknown = value;
  if (type === "title" || type === "rich_text") {
    content = [];
    if (value !== null && value !== "") {
      content = [richText(String(value))];
    }
  } else if (type === "multi_select" && Array.isArray(value)) {
    content = value.map(option);
  } else if ((type === "select" || type === "status") && value !== null) {
    content = option(String(value));
  } else if (type === "date" && value !== null) {
    content = { start: value, end: null, time_zone: null };
  }
  return { id: propertyId(name, schema), type, [type]: content };
}

function schemaResponse(name: string, schema: PropertySchema): Body {
  const { type } = schema;
  let config: Body = {};
  if (schema.options !== undefined) {
    config = { options: schema.options.map(option) };
  }
  if (type === "status") {
    config.groups = [];
  }
  if (type === "number") {
    config.format = "number";
  }
  return {
    id: propertyId(name, schema),
    name,
    description: null,
    type,
    [type]: config,
  };
}

function blockResponse(item: StoredBlock, parentId: string): Body {
  return {
    object: "block",
    id: item.id,
    parent: { type: "block_id", block_id: parentId },
    created_time: CREATED_TIME,
    last_edited_time: CREATED_TIME,
    created_by: USER,
    last_edited_by: USER,
    has_children: item.children.length > 0,
    in_trash: false,
    archived: false,
    type: item.type,
    [item.type]: item.content,
  };
}

function databaseResponse(
  database: StoredDatabase,
  sources: StoredDataSource[],
): DatabaseObjectResponse {
  return {
    object: "database",
    id: database.id,
    title: [richText(database.title)],
    description: [],
    parent: { type: "page_id", page_id: database.parentPageId },
    is_inline: false,
    in_trash: false,
    archived: false,
    is_locked: false,
    created_time: CREATED_TIME,
    last_edited_time: database.lastEdited,
    data_sources: sources.map(({ id, name }) => ({ id, name })),
    icon: null,
    cover: null,
    url: pageUrl(database.id),
    public_url: null,
  };
}

function dataSourceResponse(
  source: StoredDataSource,
  database: StoredDatabase,
): DataSourceObjectResponse {
  const properties = Object.entries(source.schema).map(([name, schema]) => [
    name,
    schemaResponse(name, schema),
  ]);
  return {
    object: "data_source",
    id: source.id,
    title: [richText(source.name)],
    description: [],
    parent: { type: "database_id", database_id: source.databaseId },
    database_parent: { type: "page_id", page_id: database.parentPageId },
    is_inline: false,
    in_trash: false,
    archived: false,
    created_time: CREATED_TIME,
    last_edited_time: source.lastEdited,
    created_by: USER,
    last_edited_by: USER,
    properties: Object.fromEntries(properties),
    icon: null,
    cover: null,
    url: pageUrl(source.databaseId),
    public_url: null,
  };
}

/** Returns one page of results. The cursor is the ID of the next item. */
function paginate<T extends { id: string }>(
  items: T[],
  startCursor: unknown,
  pageSize: unknown,
) {
  const size = Number(pageSize ?? 100);
  if (!Number.isInteger(size) || size < 1 || size > 100) {
    throw validationError("page_size should be between 1 and 100.");
  }
  let start = 0;
  if (startCursor !== undefined && startCursor !== null) {
    start = items.findIndex((item) => sameId(item.id, String(startCursor)));
    if (start === -1) {
      throw validationError(
        `The start_cursor provided is invalid: ${String(startCursor)}`,
      );
    }
  }
  const next = items.at(start + size);
  let nextCursor: string | null = null;
  if (next !== undefined) {
    nextCursor = next.id;
  }
  return { results: items.slice(start, start + size), nextCursor };
}

function listResponse(results: unknown[], nextCursor: string | null) {
  return {
    object: "list",
    results,
    next_cursor: nextCursor,
    has_more: nextCursor !== null,
  };
}

function toWords(text: string): string[] {
  const plain = text.toLowerCase().replaceAll(/['’]/g, "");
  return plain.match(/[\p{L}\p{N}]+/gu) ?? [];
}

/**
 * Every word of the query must start a word in the title. Real Notion does not
 * document its matching, so this is a simpler rule.
 */
function titleMatches(title: string, query: string): boolean {
  const titleWords = toWords(title);
  return toWords(query).every((queryWord) =>
    titleWords.some((titleWord) => titleWord.startsWith(queryWord)),
  );
}

function readRichText(value: unknown): RichText[] {
  if (!Array.isArray(value)) {
    throw validationError(
      "body failed validation: rich_text should be a list.",
    );
  }
  return value.map((item) => {
    if (item.type !== "text") {
      throw new HarnessError(`Rich text "${item.type}" is not supported`);
    }
    if (item.text.content.length > 2000) {
      throw validationError(
        "body failed validation: text.content.length should be ≤ `2000`.",
      );
    }
    const bold = item.annotations?.bold === true;
    return richText(item.text.content, bold, item.text.link?.url ?? null);
  });
}

function readBlocks(value: unknown): StoredBlock[] {
  if (!Array.isArray(value)) {
    throw validationError("body failed validation: children should be a list.");
  }
  if (value.length > 100) {
    throw validationError(
      "body failed validation: body.children.length should be ≤ `100`.",
    );
  }
  return value.map((item) => {
    if (!WRITABLE_BLOCKS.includes(item.type)) {
      throw new HarnessError(`Writing a "${item.type}" block is not supported`);
    }
    const content = { ...item[item.type] };
    if ("children" in content) {
      throw new HarnessError("Writing nested blocks is not supported");
    }
    if (item.type !== "divider") {
      content.rich_text = readRichText(content.rich_text);
    }
    return block(item.type, content);
  });
}

function plainText(item: StoredBlock): string {
  const pieces = (item.content.rich_text ?? []) as RichText[];
  return pieces.map((piece) => piece.plain_text).join("");
}

/** An in-memory Notion API that is used through the SDK's fetch option. */
export class FakeNotion {
  private readonly createdIds: string[] = [];

  constructor(private readonly workspace: Workspace) {}

  createdPages(): CreatedPage[] {
    return this.createdIds.map((id) => {
      const page = this.getPage(id);
      let parentId = "";
      if (page.parent.type === "page_id") {
        parentId = page.parent.page_id;
      }
      return {
        id: page.id,
        parent_id: parentId,
        title: page.title,
        blocks: page.blocks.map((item) => ({
          type: item.type,
          text: plainText(item),
        })),
      };
    });
  }

  fetch = async (
    url: string,
    init?: { method?: string; body?: unknown },
  ): Promise<Response> => {
    const { pathname, searchParams } = new URL(url);
    let body: Body = {};
    if (typeof init?.body === "string") {
      body = JSON.parse(init.body);
    }
    try {
      const path = pathname.replace("/v1/", "");
      const method = init?.method ?? "GET";
      return Response.json(this.route(method, path, searchParams, body));
    } catch (error) {
      if (!(error instanceof NotionApiError)) {
        throw error;
      }
      const { status, code, message } = error;
      return Response.json(
        { object: "error", status, code, message },
        { status },
      );
    }
  };

  private route(
    method: string,
    path: string,
    query: URLSearchParams,
    body: Body,
  ): unknown {
    const [resource, id, action] = path.split("/");
    const endpoint = [method, resource, action].join(" ").trim();
    switch (endpoint) {
      case "POST search":
        return this.search(body);
      case "POST pages":
        return this.createPage(body);
      case "GET databases":
        return this.getDatabase(id);
      case "GET data_sources":
        return this.getDataSource(id);
      case "POST data_sources query":
        return this.queryDataSource(id, body);
      case "GET blocks children":
        return this.listChildren(id, query);
      case "PATCH blocks children":
        return this.appendChildren(id, body);
      default:
        throw new HarnessError(`The fake does not support ${method} ${path}`);
    }
  }

  private getPage(id: string): StoredPage {
    const page = this.workspace.pages.find((item) => sameId(item.id, id));
    if (page === undefined || !page.shared) {
      throw notFoundError("page", id);
    }
    return page;
  }

  private findDatabase(id: string): StoredDatabase | undefined {
    return this.workspace.databases.find((item) => sameId(item.id, id));
  }

  private findDataSource(id: string): StoredDataSource {
    const source = this.workspace.dataSources.find((item) =>
      sameId(item.id, id),
    );
    if (source === undefined) {
      throw notFoundError("data_source", id);
    }
    return source;
  }

  private getDatabase(id: string): DatabaseObjectResponse {
    const database = this.findDatabase(id);
    // A data source ID is not a database ID. Real Notion returns this error.
    if (database === undefined) {
      throw notFoundError("database", id);
    }
    const sources = this.workspace.dataSources.filter(
      (source) => source.databaseId === database.id,
    );
    return databaseResponse(database, sources);
  }

  private getDataSource(id: string): DataSourceObjectResponse {
    const source = this.findDataSource(id);
    const database = this.findDatabase(source.databaseId);
    if (database === undefined) {
      throw new HarnessError(`Data source ${source.name} has no database`);
    }
    return dataSourceResponse(source, database);
  }

  private pageResponse(page: StoredPage): PageObjectResponse {
    let properties: Body = {
      title: propertyResponse("title", { type: "title" }, page.title),
    };
    if (page.parent.type === "data_source_id") {
      const { schema } = this.findDataSource(page.parent.data_source_id);
      properties = {};
      for (const [name, property] of Object.entries(schema)) {
        const value = page.values?.[name] ?? null;
        properties[name] = propertyResponse(name, property, value);
      }
    }
    return {
      object: "page",
      id: page.id,
      created_time: CREATED_TIME,
      last_edited_time: page.lastEdited,
      in_trash: false,
      archived: false,
      is_archived: false,
      is_locked: false,
      url: pageUrl(page.id),
      public_url: null,
      parent: page.parent,
      properties: properties as PageObjectResponse["properties"],
      icon: null,
      cover: null,
      created_by: USER,
      last_edited_by: USER,
    };
  }

  private search(body: Body) {
    checkKeys(body, ["query", "sort", "page_size", "start_cursor"], "Search");
    const sort = body.sort as Body | undefined;
    if (sort?.timestamp !== "last_edited_time") {
      throw new HarnessError("Search needs a sort by last_edited_time");
    }

    const query = String(body.query ?? "");
    const pages = this.workspace.pages.filter(
      (page) => page.shared && titleMatches(page.title, query),
    );
    const sources = this.workspace.dataSources.filter((source) =>
      titleMatches(source.name, query),
    );
    const found = [
      ...pages.map((page) => this.pageResponse(page)),
      ...sources.map((source) => this.getDataSource(source.id)),
    ];
    // ISO dates sort correctly as text.
    found.sort((a, b) => a.last_edited_time.localeCompare(b.last_edited_time));
    if (sort.direction === "descending") {
      found.reverse();
    }

    const { results, nextCursor } = paginate(
      found,
      body.start_cursor,
      body.page_size,
    );
    return listResponse(results, nextCursor);
  }

  private queryDataSource(id: string, body: Body) {
    checkKeys(body, ["filter", "page_size", "start_cursor"], "Query");
    const source = this.findDataSource(id);
    let rows = this.workspace.pages.filter(
      (page) =>
        page.parent.type === "data_source_id" &&
        page.parent.data_source_id === source.id,
    );
    if (body.filter !== undefined) {
      rows = rows.filter(compileFilter(body.filter, source.schema));
    }
    const { results, nextCursor } = paginate(
      rows,
      body.start_cursor,
      body.page_size,
    );
    return listResponse(
      results.map((row) => this.pageResponse(row)),
      nextCursor,
    );
  }

  private listChildren(id: string, query: URLSearchParams) {
    if (this.findDatabase(id) !== undefined) {
      // What real Notion returns here has not been checked.
      throw new HarnessError(
        "Listing the blocks of a database is not supported",
      );
    }
    const { results, nextCursor } = paginate(
      this.findChildren(id),
      query.get("start_cursor"),
      query.get("page_size") ?? undefined,
    );
    return listResponse(
      results.map((item) => blockResponse(item, id)),
      nextCursor,
    );
  }

  /** Finds the children of a page, or of a block on any shared page. */
  private findChildren(id: string): StoredBlock[] {
    const pages = this.workspace.pages.filter((page) => page.shared);
    const page = pages.find((item) => sameId(item.id, id));
    if (page !== undefined) {
      return page.blocks;
    }
    const waiting = pages.flatMap((item) => item.blocks);
    for (const item of waiting) {
      if (sameId(item.id, id)) {
        return item.children;
      }
      // The loop also visits the blocks added here.
      waiting.push(...item.children);
    }
    throw notFoundError("block", id);
  }

  private createPage(body: Body) {
    checkKeys(body, ["parent", "properties", "children"], "Create page");
    const parent = body.parent as Body;
    if (typeof parent.page_id !== "string") {
      throw new HarnessError("Pages can only be created under a page");
    }
    const parentPage = this.getPage(parent.page_id);
    const properties = body.properties as { title: { title: unknown } };
    const title = readRichText(properties.title.title)
      .map((piece) => piece.plain_text)
      .join("");

    const page: StoredPage = {
      id: idFor(`created page ${this.createdIds.length + 1}`),
      title,
      parent: { type: "page_id", page_id: parentPage.id },
      lastEdited: NEW_PAGE_TIME,
      shared: true,
      blocks: readBlocks(body.children ?? []),
    };
    this.workspace.pages.push(page);
    this.createdIds.push(page.id);
    parentPage.blocks.push(childPage(page.id, title));
    return this.pageResponse(page);
  }

  private appendChildren(id: string, body: Body) {
    checkKeys(body, ["children"], "Append blocks");
    const added = readBlocks(body.children);
    this.findChildren(id).push(...added);
    return listResponse(
      added.map((item) => blockResponse(item, id)),
      null,
    );
  }
}
