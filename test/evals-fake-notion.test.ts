import {
  APIErrorCode,
  Client,
  collectPaginatedAPI,
  isFullPageOrDataSource,
} from "@notionhq/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { idFor } from "../evals/fixtures/build.js";
import { HarnessError } from "../evals/fixtures/errors.js";
import { FakeNotion } from "../evals/fixtures/fake-notion.js";
import { createWorkspace } from "../evals/fixtures/workspace.js";
import { getTitle } from "../src/notion.js";

const TASKS_DATABASE = idFor("database Tasks");
const TASKS_SOURCE = idFor("data source Tasks");

let fake: FakeNotion;
let notion: Client;

function connect(): void {
  fake = new FakeNotion(createWorkspace());
  notion = new Client({
    auth: "fake-key",
    notionVersion: "2025-09-03",
    fetch: fake.fetch,
  });
}

beforeEach(() => {
  // The SDK logs each failed request as a warning.
  vi.spyOn(console, "warn").mockImplementation(() => {});
  connect();
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function searchTitles(query: string): Promise<string[]> {
  const response = await notion.search({
    query,
    sort: { direction: "descending", timestamp: "last_edited_time" },
  });
  return response.results.filter(isFullPageOrDataSource).map(getTitle);
}

async function taskNames(filter: unknown): Promise<string[]> {
  const response = await notion.dataSources.query({
    data_source_id: TASKS_SOURCE,
    filter: filter as never,
  });
  return response.results.filter(isFullPageOrDataSource).map(getTitle);
}

test("search finds pages and data sources, newest first", async () => {
  expect(await searchTitles("q3 planning")).toEqual([
    "Q3 Planning (Draft)",
    "Q3 Planning",
  ]);
  expect(await searchTitles("tasks")).toEqual(["Tasks"]);
  expect(await searchTitles("parental leave")).toEqual([]);
});

test("a page with no access is not found by search or by ID", async () => {
  expect(await searchTitles("compensation")).toEqual([]);
  await expect(
    notion.blocks.children.list({ block_id: idFor("Compensation Bands") }),
  ).rejects.toMatchObject({ code: APIErrorCode.ObjectNotFound });
});

test("a database and its data source have different IDs", async () => {
  const database = await notion.databases.retrieve({
    database_id: TASKS_DATABASE,
  });
  expect(database).toMatchObject({
    data_sources: [{ id: TASKS_SOURCE, name: "Tasks" }],
  });
  await expect(
    notion.databases.retrieve({ database_id: TASKS_SOURCE }),
  ).rejects.toMatchObject({ code: APIErrorCode.ObjectNotFound, status: 404 });
});

test("a database can have two data sources", async () => {
  const database = await notion.databases.retrieve({
    database_id: idFor("database Projects"),
  });
  expect(database).toMatchObject({
    data_sources: [{ name: "Active Projects" }, { name: "Archived Projects" }],
  });
});

test("filters rows by each kind of property", async () => {
  expect(
    await taskNames({ property: "Status", status: { equals: "Blocked" } }),
  ).toEqual([
    "Fix pairing timeout",
    "Translate setup guide",
    "Certify radio module",
  ]);
  expect(
    await taskNames({
      and: [
        { property: "Owner", select: { equals: "Tomas Lindqvist" } },
        {
          or: [
            { property: "Estimate", number: { greater_than: 5 } },
            { property: "Due", date: { before: "2026-10-01" } },
          ],
        },
      ],
    }),
  ).toEqual(["Calibrate bench sensors", "Certify radio module"]);
  expect(
    await taskNames({ property: "Name", title: { contains: "GATEWAY" } }),
  ).toEqual(["Set up spare gateway"]);
  expect(
    await taskNames({ property: "Due", date: { is_empty: true } }),
  ).toEqual(["Rename sensor models", "Clean up feature flags"]);

  const equipment = await notion.dataSources.query({
    data_source_id: idFor("data source Equipment"),
    filter: {
      and: [
        { property: "Calibrated", checkbox: { equals: false } },
        { property: "Tags", multi_select: { contains: "electronics" } },
      ],
    },
  });
  expect(
    equipment.results.filter(isFullPageOrDataSource).map(getTitle),
  ).toEqual(["Soldering station", "Water flow meter", "Label printer"]);
});

test.each([
  ["a wrong property name", { property: "State", status: { equals: "Done" } }],
  ["a wrong filter type", { property: "Status", select: { equals: "Done" } }],
  ["an unknown option", { property: "Status", status: { equals: "Closed" } }],
  ["an unknown operator", { property: "Status", status: { contains: "Do" } }],
  ["an empty filter", {}],
])("%s returns validation_error", async (_name, filter) => {
  await expect(taskNames(filter)).rejects.toMatchObject({
    code: APIErrorCode.ValidationError,
    status: 400,
  });
});

test("an empty database returns no rows but still checks the filter", async () => {
  const data_source_id = idFor("data source Incident Log");
  const response = await notion.dataSources.query({ data_source_id });
  expect(response.results).toEqual([]);
  await expect(
    notion.dataSources.query({
      data_source_id,
      filter: { property: "Wrong", checkbox: { equals: true } },
    }),
  ).rejects.toMatchObject({ code: APIErrorCode.ValidationError });
});

test("pages through a long page and a long query", async () => {
  const block_id = idFor("Field Trial Log");
  const first = await notion.blocks.children.list({ block_id });
  expect(first.results).toHaveLength(100);
  expect(first.has_more).toBe(true);
  const all = await collectPaginatedAPI(notion.blocks.children.list, {
    block_id,
  });
  expect(new Set(all.map((item) => item.id)).size).toBe(140);

  const rows = await collectPaginatedAPI(notion.dataSources.query, {
    data_source_id: TASKS_SOURCE,
    page_size: 20,
  });
  expect(rows).toHaveLength(26);
  await expect(
    notion.dataSources.query({
      data_source_id: TASKS_SOURCE,
      start_cursor: idFor("not a cursor"),
    }),
  ).rejects.toMatchObject({ code: APIErrorCode.ValidationError });
});

test("a created page can be read, found and extended", async () => {
  const paragraph = (content: string) => ({
    type: "paragraph" as const,
    paragraph: { rich_text: [{ type: "text" as const, text: { content } }] },
  });
  const page = await notion.pages.create({
    parent: { page_id: idFor("Q4 Planning") },
    properties: {
      title: { title: [{ text: { content: "New" }, type: "text" }] },
    },
    children: [paragraph("one")],
  });
  await notion.blocks.children.append({
    block_id: page.id,
    children: [paragraph("two")],
  });

  expect(await searchTitles("new")).toEqual(["New"]);
  expect(fake.createdPages()).toEqual([
    {
      id: page.id,
      parent_id: idFor("Q4 Planning"),
      title: "New",
      blocks: [
        { type: "paragraph", text: "one" },
        { type: "paragraph", text: "two" },
      ],
    },
  ]);
  const parent = await notion.blocks.children.list({
    block_id: idFor("Q4 Planning"),
  });
  expect(parent.results.at(-1)).toMatchObject({
    type: "child_page",
    id: page.id,
  });
});

test("a page cannot be created under a page with no access", async () => {
  await expect(
    notion.pages.create({
      parent: { page_id: idFor("Compensation Bands") },
      properties: {
        title: { title: [{ type: "text", text: { content: "x" } }] },
      },
    }),
  ).rejects.toMatchObject({ code: APIErrorCode.ObjectNotFound });
  expect(fake.createdPages()).toEqual([]);
});

test("changes do not reach another workspace", async () => {
  await notion.pages.create({
    parent: { page_id: idFor("Q4 Planning") },
    properties: {
      title: { title: [{ type: "text", text: { content: "Mine" } }] },
    },
  });
  connect();
  expect(await searchTitles("mine")).toEqual([]);
});

test("anything unsupported is a harness error, not an empty result", async () => {
  await expect(
    notion.pages.retrieve({ page_id: idFor("Travel Policy") }),
  ).rejects.toThrow(HarnessError);
  await expect(notion.users.list({})).rejects.toThrow(HarnessError);
  await expect(notion.search({ query: "x" })).rejects.toThrow(HarnessError);
  await expect(
    notion.blocks.children.list({ block_id: TASKS_DATABASE }),
  ).rejects.toThrow(HarnessError);
  await expect(
    notion.dataSources.query({ data_source_id: TASKS_SOURCE, sorts: [] }),
  ).rejects.toThrow(HarnessError);
  await expect(
    taskNames({ property: "Due", date: { next_week: {} } }),
  ).rejects.toThrow(HarnessError);
  await expect(
    taskNames({ property: "Due", date: { before: "today" } }),
  ).rejects.toThrow(HarnessError);
  await expect(
    taskNames({
      timestamp: "created_time",
      created_time: { after: "2026-01-01" },
    }),
  ).rejects.toThrow(HarnessError);
});
