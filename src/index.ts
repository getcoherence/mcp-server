#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { configure } from "./api.js";
import { ALL_TOOLS } from "./tools.js";

// ── Configuration ────────────────────────────────────────────────────────────

const API_URL = process.env.COHERENCE_API_URL ?? "https://api.getcoherence.io/v1";
const API_TOKEN = process.env.COHERENCE_API_TOKEN;

if (!API_TOKEN) {
  console.error(
    "Error: COHERENCE_API_TOKEN is required.\n" +
      "Create an API key at Settings → API Keys in your Coherence workspace, then:\n" +
      "  export COHERENCE_API_TOKEN=sk_live_..."
  );
  process.exit(1);
}

if (!API_TOKEN.startsWith("sk_live_") && !API_TOKEN.startsWith("eyJ")) {
  console.error(
    "Warning: COHERENCE_API_TOKEN does not look like an API key (sk_live_...) or JWT (eyJ...).\n" +
      "Continuing anyway — the server will respond with 401 if the token is invalid."
  );
}

configure({ baseUrl: API_URL, token: API_TOKEN });

// ── MCP Server ───────────────────────────────────────────────────────────────

const server = new McpServer({
  name: "coherence-platform",
  version: "0.1.0",
});

// Register each tool with its Zod schema
for (const tool of ALL_TOOLS) {
  server.tool(
    tool.name,
    tool.description,
    tool.schema,
    async (args) => {
      try {
        const result = await tool.handler(args as Record<string, unknown>);
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text" as const, text: `Error: ${message}` }],
          isError: true,
        };
      }
    }
  );
}

// ── Start ────────────────────────────────────────────────────────────────────

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
