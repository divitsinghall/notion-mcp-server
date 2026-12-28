import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** Every eval file is written here, so a key can never end up in one. */
export function writeOutput(file: string, text: string): void {
  let safeText = text;
  for (const name of ["ANTHROPIC_API_KEY", "NOTION_API_KEY"]) {
    const key = process.env[name];
    if (key) {
      safeText = safeText.replaceAll(key, `[${name}]`);
    }
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, safeText);
}
