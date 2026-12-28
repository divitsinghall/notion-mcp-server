import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";

// Print the key the process sees instead of starting the real server.
const PRINT_KEY = "console.log(`key=${process.env.NOTION_API_KEY}`);\n";

let dir: string;

beforeEach(() => {
  // A copy inside the repo keeps the real .env untouched and still finds tsx.
  dir = mkdtempSync(join(process.cwd(), ".tmp-env-"));
  cpSync("package.json", join(dir, "package.json"));
  mkdirSync(join(dir, "src"));
  mkdirSync(join(dir, "dist"));
  writeFileSync(join(dir, "src", "index.ts"), PRINT_KEY);
  writeFileSync(join(dir, "dist", "index.js"), PRINT_KEY);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function runScript(script: string, key?: string): string {
  const env = { ...process.env };
  delete env.NOTION_API_KEY;
  if (key !== undefined) {
    env.NOTION_API_KEY = key;
  }
  return execFileSync("npm", ["run", "--silent", script], {
    cwd: dir,
    env,
    encoding: "utf8",
  });
}

test.each(["dev", "start"])("npm run %s reads .env", (script) => {
  writeFileSync(join(dir, ".env"), "NOTION_API_KEY=from_file\n");
  expect(runScript(script)).toContain("key=from_file");
});

test.each(["dev", "start"])("npm run %s works without .env", (script) => {
  expect(runScript(script, "from_shell")).toContain("key=from_shell");
});

test("a key set in the shell wins over .env", () => {
  writeFileSync(join(dir, ".env"), "NOTION_API_KEY=from_file\n");
  expect(runScript("start", "from_shell")).toContain("key=from_shell");
});
