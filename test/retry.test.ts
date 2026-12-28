import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createNotionClient } from "../src/notion.js";
import { callTool, listOf } from "./helpers.js";

// These tests use the real SDK client. Only fetch is fake.
beforeEach(() => {
  // The SDK logs each failed attempt as a warning.
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function rateLimited(): Response {
  const body = {
    object: "error",
    status: 429,
    code: "rate_limited",
    message: "Rate limited.",
  };
  return Response.json(body, { status: 429, headers: { "retry-after": "0" } });
}

test("the SDK retries a rate-limited request", async () => {
  const fetch = vi.fn(async () => Response.json(listOf([])));
  fetch.mockResolvedValueOnce(rateLimited());
  vi.stubGlobal("fetch", fetch);

  const result = await callTool(
    createNotionClient("fake_key"),
    "search_notion",
    { query: "x" },
  );

  expect(result.isError).toBe(false);
  expect(fetch).toHaveBeenCalledTimes(2);
});

test("the tool reports a rate limit after two retries", async () => {
  const fetch = vi.fn(async () => rateLimited());
  vi.stubGlobal("fetch", fetch);

  const result = await callTool(
    createNotionClient("fake_key"),
    "search_notion",
    { query: "x" },
  );

  expect(result.isError).toBe(true);
  expect(result.text).toContain("Wait at least a minute");
  expect(fetch).toHaveBeenCalledTimes(3);
});
