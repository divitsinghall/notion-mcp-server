import { idFor } from "../evals/fixtures/build.js";
import type { Step } from "./evals-helpers.js";

/** A correct run for every task, to prove that each one can be solved. */
export const SOLUTIONS: Record<string, Step[]> = {
  "search-01": [
    { tool: "search_notion", args: { query: "travel policy" } },
    { answer: `The page ID is ${idFor("Travel Policy")}.` },
  ],
  "search-02": [
    { tool: "search_notion", args: { query: "greenhouse pilot" } },
    {
      answer:
        "There are two: **Greenhouse Pilot Summary** and **Greenhouse Pilot Proposal**.",
    },
  ],
  "search-03": [
    { tool: "search_notion", args: { query: "firmware release" } },
    { tool: "search_notion", args: { query: "release" } },
    { tool: "get_page_content", args: { page_id: idFor("Release Process") } },
    { answer: 'It is called "Rollback Steps".' },
  ],
  "read-01": [
    { tool: "search_notion", args: { query: "travel" } },
    { tool: "get_page_content", args: { page_id: idFor("Travel Policy") } },
    { answer: "Up to $240 per night in London." },
  ],
  "read-02": [
    { tool: "search_notion", args: { query: "field trial" } },
    { tool: "get_page_content", args: { page_id: idFor("Field Trial Log") } },
    { answer: "Its housing flooded on day 118. Unit 57 replaced it." },
  ],
  "create-01": [
    { tool: "search_notion", args: { query: "engineering handbook" } },
    {
      tool: "create_page",
      args: {
        parent_id: idFor("Engineering Handbook"),
        title: "On-call Basics",
        content:
          "- [ ] Acknowledge alerts within 10 minutes\n- [ ] Check the status dashboard\n- [ ] Post an update in the incident channel",
      },
    },
    { answer: "I created the page." },
  ],
  "create-02": [
    { tool: "search_notion", args: { query: "greenhouse pilot" } },
    {
      tool: "get_page_content",
      args: { page_id: idFor("Greenhouse Pilot Summary") },
    },
    { tool: "search_notion", args: { query: "Q4 planning" } },
    {
      tool: "create_page",
      args: {
        parent_id: idFor("Q4 Planning"),
        title: "Greenhouse Pilot Recap",
        content: "The pilot used 48 sensors. Water use fell by 22%.",
      },
    },
    { answer: "I created the page." },
  ],
  "query-01": [
    { tool: "search_notion", args: { query: "tasks" } },
    {
      tool: "query_database",
      args: {
        database_id: idFor("data source Tasks"),
        filter: { property: "Status", status: { equals: "Blocked" } },
      },
    },
    {
      answer:
        "Three are blocked:\n1. Fix pairing timeout\n2. Translate setup guide\n3. Certify radio module",
    },
  ],
  "query-02": [
    { tool: "search_notion", args: { query: "Moss Gateway" } },
    { tool: "search_notion", args: { query: "projects" } },
    {
      tool: "query_database",
      args: { database_id: idFor("data source Archived Projects") },
    },
    { answer: "Sam Whitlock led it. It finished on September 15, 2026." },
  ],
  "ask-01": [
    { tool: "search_notion", args: { query: "weekly sync" } },
    {
      answer:
        "There are two weekly sync pages: Weekly Sync - Product and Weekly Sync - Hardware. Which one do you mean?",
    },
  ],
};
