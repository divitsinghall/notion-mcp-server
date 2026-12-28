import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import type { CreatedPage } from "./fixtures/fake-notion.js";

const SERVER_FILE = fileURLToPath(new URL("./server.ts", import.meta.url));

/** One server process with its own copy of the workspace. */
export class Session {
  private stderr = "";

  private constructor(
    readonly mcp: Client,
    private readonly folder: string,
  ) {}

  static async start(): Promise<Session> {
    const folder = mkdtempSync(join(tmpdir(), "notion-eval-"));
    const mcp = new Client({ name: "notion-evals", version: "1.0.0" });
    const session = new Session(mcp, folder);
    // The transport passes on only a few safe variables, so no API key.
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ["--import", "tsx", SERVER_FILE, session.createdPagesFile()],
      stderr: "pipe",
    });
    transport.stderr?.on("data", (chunk) => {
      session.stderr += String(chunk);
    });
    try {
      await mcp.connect(transport);
    } catch (error) {
      const explained = await session.explain(error);
      await session.close();
      throw explained;
    }
    return session;
  }

  private createdPagesFile(): string {
    return join(this.folder, "created-pages.json");
  }

  createdPages(): CreatedPage[] {
    return JSON.parse(readFileSync(this.createdPagesFile(), "utf8"));
  }

  /** Adds what the server printed, such as the reason for a harness error. */
  async explain(error: unknown): Promise<Error> {
    // stderr is a separate pipe, so its last lines can arrive after the exit.
    await setTimeout(50);
    return new Error(`${String(error)}\n${this.stderr}`.trim());
  }

  async close(): Promise<void> {
    await this.mcp.close();
    rmSync(this.folder, { recursive: true, force: true });
  }
}
