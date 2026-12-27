import { expect, test, vi } from "vitest";
import {
  DATABASE_ID,
  OTHER_SOURCE_ID,
  SOURCE_ID,
  callTool,
  database,
  listOf,
  notFound,
} from "./helpers.js";

test("queries the data source of a database, not the database ID", async () => {
  const query = vi.fn(async () => listOf([]));
  const notion = {
    databases: {
      retrieve: async () => database([{ id: SOURCE_ID, name: "Tasks" }]),
    },
    dataSources: { query },
  };

  await callTool(notion, "query_database", { database_id: DATABASE_ID });

  expect(query).toHaveBeenCalledWith(
    expect.objectContaining({ data_source_id: SOURCE_ID }),
  );
});

test("lists the options when a database has several data sources", async () => {
  const query = vi.fn(async () => listOf([]));
  const notion = {
    databases: {
      retrieve: async () =>
        database([
          { id: SOURCE_ID, name: "Tasks" },
          { id: OTHER_SOURCE_ID, name: "Archive" },
        ]),
    },
    dataSources: { query },
  };

  const result = await callTool(notion, "query_database", {
    database_id: DATABASE_ID,
  });

  expect(result.isError).toBe(true);
  expect(result.text).toContain(`Tasks: ${SOURCE_ID}`);
  expect(result.text).toContain(`Archive: ${OTHER_SOURCE_ID}`);
  expect(query).not.toHaveBeenCalled();
});

test("explains a database with no data source", async () => {
  const notion = {
    databases: { retrieve: async () => database([]) },
    dataSources: { query: async () => listOf([]) },
  };

  const result = await callTool(notion, "query_database", {
    database_id: DATABASE_ID,
  });

  expect(result.isError).toBe(true);
  expect(result.text).toContain("no data source");
});

test("accepts a data source ID directly", async () => {
  const query = vi.fn(async () => listOf([]));
  const notion = {
    databases: {
      retrieve: async () => {
        throw notFound();
      },
    },
    dataSources: { query },
  };

  await callTool(notion, "query_database", { database_id: SOURCE_ID });

  expect(query).toHaveBeenCalledWith(
    expect.objectContaining({ data_source_id: SOURCE_ID }),
  );
});
