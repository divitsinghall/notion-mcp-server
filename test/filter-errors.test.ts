import { APIErrorCode } from "@notionhq/client";
import { expect, test } from "vitest";
import {
  DATABASE_ID,
  SOURCE_ID,
  apiError,
  callTool,
  database,
} from "./helpers.js";

const FILTER = { property: "State", status: { equals: "Done" } };

function fakeNotion(retrieveSource: () => Promise<unknown>) {
  return {
    databases: {
      retrieve: async () => database([{ id: SOURCE_ID, name: "Tasks" }]),
    },
    dataSources: {
      query: async () => {
        throw apiError(
          APIErrorCode.ValidationError,
          400,
          "Could not find property with name or id: State",
        );
      },
      retrieve: retrieveSource,
    },
  };
}

test("lists property names and types when a filter is invalid", async () => {
  const notion = fakeNotion(async () => ({
    object: "data_source",
    id: SOURCE_ID,
    properties: {
      Name: { name: "Name", type: "title" },
      Status: { name: "Status", type: "status" },
    },
  }));

  const result = await callTool(notion, "query_database", {
    database_id: DATABASE_ID,
    filter: FILTER,
  });

  expect(result.isError).toBe(true);
  expect(result.text).toContain("with name or id: State");
  expect(result.text).toContain("- Name (title)\n- Status (status)");
});

test("still reports the filter error when the schema cannot be read", async () => {
  const notion = fakeNotion(async () => {
    throw apiError(APIErrorCode.InternalServerError, 500, "Unexpected.");
  });

  const result = await callTool(notion, "query_database", {
    database_id: DATABASE_ID,
    filter: FILTER,
  });

  expect(result.isError).toBe(true);
  expect(result.text).toContain("with name or id: State");
});
