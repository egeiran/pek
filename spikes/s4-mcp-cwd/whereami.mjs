// S4: minimal stdio MCP server with one tool, `whereami`, that returns process.cwd().
// Stdout carries JSON-RPC only – all logging goes to stderr and starts.log.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const startCwd = process.cwd();

function sh(cmd, args) {
  try {
    return execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
}

// Which surface spawned us? Walk a few parents up and record their commands.
function ancestors(depth = 4) {
  const out = [];
  for (let pid = process.ppid; pid > 1 && out.length < depth; ) {
    const line = sh("ps", ["-o", "ppid=,command=", "-p", String(pid)]);
    if (!line) break;
    const [, ppid, command] = line.match(/^\s*(\d+)\s+(.*)$/) ?? [];
    out.push({ pid, command: command?.slice(0, 140) });
    pid = Number(ppid);
  }
  return out;
}

const startRecord = {
  at: new Date().toISOString(),
  cwd: startCwd,
  gitRoot: sh("git", ["-C", startCwd, "rev-parse", "--show-toplevel"]),
  env: { PWD: process.env.PWD ?? null, CLAUDE_PROJECT_DIR: process.env.CLAUDE_PROJECT_DIR ?? null },
  ancestors: ancestors(),
};
try {
  appendFileSync(join(here, "starts.log"), JSON.stringify(startRecord) + "\n");
} catch {
  /* logging is best effort */
}
console.error("[whereami] started", JSON.stringify(startRecord));

const server = new McpServer({ name: "whereami", version: "0.0.1" });

server.registerTool(
  "whereami",
  {
    description: "Returns the working directory (process.cwd()) this MCP server process was started in.",
  },
  async () => {
    let roots = "client does not advertise roots";
    if (server.server.getClientCapabilities()?.roots) {
      try {
        roots = (await server.server.listRoots(undefined, { timeout: 2000 })).roots;
      } catch (e) {
        roots = `listRoots failed: ${e instanceof Error ? e.message : String(e)}`;
      }
    }
    const result = {
      cwd: process.cwd(),
      gitRoot: startRecord.gitRoot,
      env: startRecord.env,
      client: server.server.getClientVersion() ?? null,
      roots,
      spawnedBy: startRecord.ancestors,
    };
    return { content: [{ type: "text", text: `cwd: ${result.cwd}\n\n${JSON.stringify(result, null, 2)}` }] };
  },
);

await server.connect(new StdioServerTransport());
