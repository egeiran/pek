// Protocol-level smoke test: spawn whereami.mjs from several cwds the way an MCP client
// would (initialize → tools/list → tools/call) and check that the tool reports that cwd.
// This proves the server, not Claude Code's behaviour – that part needs the three surfaces.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { mkdtempSync, realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const server = join(dirname(fileURLToPath(import.meta.url)), "whereami.mjs");
const dirs = [homedir(), realpathSync(mkdtempSync(join(tmpdir(), "pek-s4-"))), dirname(server)];

let ok = true;
for (const cwd of dirs) {
  const transport = new StdioClientTransport({ command: process.execPath, args: [server], cwd, stderr: "ignore" });
  const client = new Client({ name: "pek-s4-smoke", version: "0.0.1" });
  await client.connect(transport);
  const tools = (await client.listTools()).tools.map((t) => t.name);
  const res = await client.callTool({ name: "whereami", arguments: {} });
  const text = res.content[0].text;
  const reported = text.split("\n")[0].replace(/^cwd: /, "");
  const pass = reported === cwd && tools.includes("whereami");
  ok &&= pass;
  console.log(`${pass ? "OK " : "BAD"} spawned in ${cwd} → whereami says ${reported} (tools: ${tools.join(", ")})`);
  await client.close();
}
console.log(ok ? "SMOKE GREEN" : "SMOKE RED");
process.exit(ok ? 0 : 1);
