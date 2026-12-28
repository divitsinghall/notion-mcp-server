# notion-mcp-server

A [Model Context Protocol (MCP)](https://modelcontextprotocol.io) server that exposes your Notion workspace to any MCP-compatible AI client (Claude Desktop, Cursor, etc.). Built with TypeScript, the official `@notionhq/client` v5 SDK, and `@modelcontextprotocol/sdk`.

---

## Tools exposed

| Tool name | Description | Parameters |
|---|---|---|
| `search_notion` | Search pages and data sources by title | `query: string`, `limit?: number`, `cursor?: string` |
| `get_page_content` | Read the content of a page as Markdown-like text | `page_id: string` |
| `create_page` | Create a page under a parent page from basic Markdown | `parent_id: string`, `title: string`, `content: string` |
| `query_database` | Query a database and return the ID, URL and property values of each row | `database_id: string`, `filter?: object`, `limit?: number`, `cursor?: string` |

`get_page_content` renders headings, paragraphs, lists, to-dos, toggles, quotes, callouts, code blocks, dividers and tables. Nested blocks are indented, and links and bold text are kept. Child pages are listed with their IDs but not expanded. Other block types appear as `[Unsupported block: type]`.

---

## Project structure

```
src/
  index.ts       Entry point: reads the key and starts the stdio server
  tools.ts       Tool definitions and Zod schemas
  notion.ts      Notion API calls
  markdown.ts    Markdown to Notion blocks
  render.ts      Notion blocks to text
  properties.ts  Database rows to text
  errors.ts      Error messages for the model
test/            Tests with a fake Notion client, no key needed
```

---

## Prerequisites

- Node.js 22.9 or newer (the npm scripts use Node's `--env-file-if-exists` flag)
- A Notion integration token — create one at [notion.so/my-integrations](https://www.notion.so/my-integrations)
- The pages / databases you want to access must have the integration **shared** with them inside Notion

---

## Setup

**1. Clone and install**

```bash
git clone https://github.com/divitsinghall/notion-mcp-server.git
cd notion-mcp-server
npm install
```

**2. Set your API key**

Copy `.env.example` to `.env` in the project root and fill in the key:

```
NOTION_API_KEY=your_notion_integration_token_here
```

`npm run dev` and `npm start` load this file. An MCP client that starts `dist/index.js` itself does not, so set the key in the client config as shown below.

**3. Build**

```bash
npm run build
```

This compiles TypeScript to `dist/` via `tsc`.

---

## Running

**Development** (runs directly with `tsx`, no build step needed):

```bash
npm run dev
```

**Production** (runs the compiled output):

```bash
npm start
```

The server communicates over **stdio** — stdout is reserved for the MCP protocol, diagnostics are printed to stderr.

---

## Connecting to an MCP client

### Claude Desktop

Add the following to your `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "notion": {
      "command": "node",
      "args": ["/absolute/path/to/notion-mcp-server/dist/index.js"],
      "env": {
        "NOTION_API_KEY": "your_notion_integration_token_here"
      }
    }
  }
}
```

### Cursor

Add to `.cursor/mcp.json` in your project (or the global Cursor settings):

```json
{
  "mcpServers": {
    "notion": {
      "command": "node",
      "args": ["/absolute/path/to/notion-mcp-server/dist/index.js"],
      "env": {
        "NOTION_API_KEY": "your_notion_integration_token_here"
      }
    }
  }
}
```

---

## Key dependencies

| Package | Version | Purpose |
|---|---|---|
| `@notionhq/client` | ^5.17.0 | Official Notion SDK |
| `@modelcontextprotocol/sdk` | ^1.29.0 | MCP server framework |
| `zod` | ^3.25.76 | Tool parameter validation / schemas |
| `typescript` | ^5.9.3 | Build toolchain |
| `tsx` | ^4.21.0 | Dev-time TypeScript execution |

---

## Notes

- **Database IDs**: in Notion API version 2025-09-03 a database and its data sources have different IDs. `query_database` accepts either. For a database ID it looks up the data source, and if there is more than one it returns the list to choose from.
- **Creating pages**: headings, bullets, numbered lists, to-dos, quotes, code blocks, `---` dividers and paragraphs become Notion blocks. Bold text and http or https links are formatted. Nested lists are flattened, and tables and other inline styles are kept as typed. Long content is sent in batches. If a later batch fails, the tool returns the page ID and says the page is incomplete.
- **Errors**: a failed call returns `isError: true` with a message that says what to do next, for example to share the page with the integration.
- **Limits**: search and queries return 20 results by default and 100 at most, with a cursor for the next page. Page content stops at 50,000 characters with a message that it was truncated.
- **`.env` is git-ignored** — your integration token will never be committed.
