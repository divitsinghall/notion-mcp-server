import { APIErrorCode } from "@notionhq/client";
import { expect, test, vi } from "vitest";
import { PAGE_ID, apiError, callTool, notFound } from "./helpers.js";

function failingRead(error: Error) {
  return {
    blocks: {
      children: {
        list: async () => {
          throw error;
        },
      },
    },
  };
}

test.each([
  {
    name: "not found",
    error: notFound(),
    expected: "may not be shared with the integration",
  },
  {
    name: "bad key",
    error: apiError(APIErrorCode.Unauthorized, 401, "API token is invalid."),
    expected: "Check NOTION_API_KEY",
  },
  {
    name: "missing capability",
    error: apiError(APIErrorCode.RestrictedResource, 403, "Insufficient."),
    expected: "does not have permission",
  },
  {
    name: "rate limit",
    error: apiError(APIErrorCode.RateLimited, 429, "Rate limited."),
    expected: "Wait at least a minute",
  },
  {
    name: "Notion outage",
    error: apiError(APIErrorCode.ServiceUnavailable, 503, "Unavailable."),
    expected: "temporary problem",
  },
])("explains what to do about: $name", async ({ error, expected }) => {
  const result = await callTool(failingRead(error), "get_page_content", {
    page_id: PAGE_ID,
  });

  expect(result.isError).toBe(true);
  expect(result.text).toContain(expected);
});

test("warns that a page may exist after a failed create", async () => {
  const create = async () => {
    throw apiError(APIErrorCode.ServiceUnavailable, 503, "Unavailable.");
  };

  const result = await callTool({ pages: { create } }, "create_page", {
    parent_id: PAGE_ID,
    title: "Test",
    content: "",
  });

  expect(result.isError).toBe(true);
  expect(result.text).toContain("may already exist");
});

test.each([
  { name: "get_page_content", args: { page_id: "my-page" } },
  {
    name: "create_page",
    args: { parent_id: "my-page", title: "Test", content: "" },
  },
  { name: "query_database", args: { database_id: "my-page" } },
])("$name rejects an invalid ID before calling Notion", async (tool) => {
  const request = vi.fn(async () => {
    throw new Error("Notion was called");
  });
  const notion = {
    blocks: { children: { list: request } },
    pages: { create: request },
    databases: { retrieve: request },
  };

  const result = await callTool(notion, tool.name, tool.args);

  expect(result.isError).toBe(true);
  expect(result.text).toContain('"my-page" is not a Notion ID');
  expect(request).not.toHaveBeenCalled();
});
