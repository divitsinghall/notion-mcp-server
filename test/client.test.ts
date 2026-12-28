import { Client } from "@notionhq/client";
import { afterEach, expect, test, vi } from "vitest";
import { createNotionClient } from "../src/notion.js";

const originalVersion = Client.defaultNotionVersion;

afterEach(() => {
  Object.assign(Client, { defaultNotionVersion: originalVersion });
  vi.unstubAllGlobals();
});

test("sends API version 2025-09-03 even if the SDK default changes", async () => {
  Object.assign(Client, { defaultNotionVersion: "2099-01-01" });
  const fetch = vi.fn(async () => new Response("{}"));
  vi.stubGlobal("fetch", fetch);

  await createNotionClient("fake_key").search({ query: "x" });

  expect(fetch).toHaveBeenCalledWith(
    expect.any(String),
    expect.objectContaining({
      headers: expect.objectContaining({ "Notion-Version": "2025-09-03" }),
    }),
  );
});
