// `pek doctor`: reads Claude Code's config and the daemon, never changes either.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DaemonClient } from "../src/client.js";
import { diagnose, formatReport, type DoctorEnv } from "../src/doctor.js";
import { PROTOCOL } from "../src/server.js";
import { cleanupAll, fakeResolver, ORIGIN, pinCreate, startDaemon, tempDir, tempRepo } from "./helpers.js";

afterEach(cleanupAll);

const CLI = "/opt/pek/packages/daemon/dist/cli.js";

function env(overrides: Partial<DoctorEnv> & Pick<DoctorEnv, "client" | "daemonUrl" | "pekHome" | "cwd">): DoctorEnv {
  const claudeDir = tempDir("pek-claude-");
  return { claudeDir, claudeJson: join(claudeDir, ".claude.json"), cli: CLI, ...overrides };
}

function registerUser(e: DoctorEnv, cli = CLI): void {
  writeFileSync(e.claudeJson, JSON.stringify({ mcpServers: { pek: { type: "stdio", command: "/usr/bin/node", args: [cli, "mcp"] } } }));
  writeFileSync(
    join(e.claudeDir, "settings.json"),
    JSON.stringify({ hooks: { UserPromptSubmit: [{ hooks: [{ type: "command", command: `/usr/bin/node ${cli} hook` }] }] } }),
  );
}

describe("pek doctor", () => {
  it("reports a healthy setup, the origin's repo and pins with their delivered state", async () => {
    const repo = tempRepo();
    const daemon = await startDaemon({ resolver: fakeResolver({ [ORIGIN]: repo }) });
    const client = new DaemonClient({ baseUrl: daemon.url, token: daemon.token });
    await fetch(`${daemon.url}/pins`, { method: "POST", headers: daemon.headers(), body: JSON.stringify(pinCreate()) });
    await fetch(`${daemon.url}/pins`, { method: "POST", headers: daemon.headers(), body: JSON.stringify(pinCreate({ comment: "andre" })) });
    await client.deliver(repo);
    await fetch(`${daemon.url}/pins`, { method: "POST", headers: daemon.headers(), body: JSON.stringify(pinCreate({ comment: "tredje" })) });

    const e = env({ client, daemonUrl: daemon.url, pekHome: daemon.home, cwd: tempDir() });
    registerUser(e);
    const checks = await diagnose(e, `${ORIGIN}/pricing?x=1`);
    const report = formatReport(checks, "header");

    expect(checks.filter((c) => c.state === "fail")).toEqual([]);
    expect(report).toContain(`✓ Daemon: pek test på ${daemon.url}`);
    expect(report).toContain("✓ MCP: registrert");
    expect(report).toContain("✓ Hook: registrert");
    expect(report).toContain(`✓ ${ORIGIN} → ${repo}`);
    expect(report).toContain("3 open; 1 i køen");
    expect(report).toContain("Claude-økter i repoet: ingen funnet");
    expect(report).toMatch(/#3 «tredje».* · i køen/);
    expect(report).toMatch(/#1 «.*» .* · levert/);
    // Read-only: the undelivered pin is still undelivered afterwards.
    expect((await client.deliver(repo)).pins.map((p) => p.comment)).toEqual(["tredje"]);
  });

  it("explains what is missing: no token, daemon down, nothing registered", async () => {
    const home = tempDir();
    const client = new DaemonClient({ baseUrl: "http://127.0.0.1:9", token: null, timeoutMs: 500 });
    const checks = await diagnose(env({ client, daemonUrl: "http://127.0.0.1:9", pekHome: home, cwd: tempRepo() }));
    const failed = checks.filter((c) => c.state === "fail").map((c) => c.label);
    expect(failed).toHaveLength(4);
    expect(failed[0]).toMatch(/^Token: mangler/);
    expect(failed[1]).toMatch(/^Daemon: svarer ikke .*pek start/);
    expect(failed[2]).toMatch(/^MCP: ikke registrert .*pek install/);
    expect(failed[3]).toMatch(/^Hook: ikke registrert/);
  });

  it("says whether text edits are written, and flags a config.json that is not valid JSON", async () => {
    const home = tempDir();
    const client = new DaemonClient({ baseUrl: "http://127.0.0.1:9", token: null, timeoutMs: 500 });
    const report = async () => formatReport(await diagnose(env({ client, daemonUrl: "http://127.0.0.1:9", pekHome: home, cwd: tempDir() })), "h");
    expect(await report()).toContain("Tekstredigering: blir pins (direkte skriving er av, ingen config.json)");
    writeFileSync(join(home, "config.json"), '"textEdits": { "write": true }'); // the outer braces forgotten
    expect(await report()).toMatch(/✗ Config: .*config\.json er ikke gyldig JSON/);
    writeFileSync(join(home, "config.json"), JSON.stringify({ textEdits: { write: true } }));
    expect(await report()).toContain("Tekstredigering: skriver direkte i koden");
  });

  it("warns when the running daemon is older than this pek (restart after an update)", async () => {
    const daemon = await startDaemon({ resolver: fakeResolver({}) });
    class OldDaemon extends DaemonClient {
      override async health() {
        return { ok: true, version: "0.0.0" }; // protocol 1: no field
      }
    }
    const client = new OldDaemon({ baseUrl: daemon.url, token: daemon.token });
    const checks = await diagnose(env({ client, daemonUrl: daemon.url, pekHome: daemon.home, cwd: tempDir() }));
    expect(checks.find((c) => c.label.startsWith("Daemon"))).toMatchObject({ state: "warn", label: expect.stringContaining("pek start") });
  });

  it("warns when the daemon runs another build with the same protocol (rebuilt, not restarted)", async () => {
    const daemon = await startDaemon({ resolver: fakeResolver({}) });
    class Rebuilt extends DaemonClient {
      override async health() {
        return { ok: true, version: "0.0.0", protocol: PROTOCOL, build: 1000 };
      }
    }
    const client = new Rebuilt({ baseUrl: daemon.url, token: daemon.token });
    const base = { client, daemonUrl: daemon.url, pekHome: daemon.home, cwd: tempDir() };
    expect((await diagnose(env({ ...base, build: 2000 }))).find((c) => c.label.startsWith("Daemon"))?.state).toBe("warn");
    expect((await diagnose(env({ ...base, build: 1000 }))).find((c) => c.label.startsWith("Daemon"))?.state).toBe("ok");
    class NoStamp extends DaemonClient {
      override async health() {
        return { ok: true, version: "0.0.0", protocol: PROTOCOL }; // from before build stamps
      }
    }
    const old = new NoStamp({ baseUrl: daemon.url, token: daemon.token });
    expect((await diagnose(env({ ...base, client: old, build: 2000 }))).find((c) => c.label.startsWith("Daemon"))?.state).toBe("warn");
  });

  it("tells a rejected token apart from a daemon that is down", async () => {
    const daemon = await startDaemon({ resolver: fakeResolver({}) });
    const client = new DaemonClient({ baseUrl: daemon.url, token: "wrong" });
    const checks = await diagnose(env({ client, daemonUrl: daemon.url, pekHome: daemon.home, cwd: tempDir() }));
    expect(checks.find((c) => c.label.startsWith("Daemon"))?.label).toMatch(/avviser tokenet/);
  });

  it("warns about registrations that point at another checkout, and finds project-level config", async () => {
    const daemon = await startDaemon({ resolver: fakeResolver({}) });
    const repo = tempRepo();
    const client = new DaemonClient({ baseUrl: daemon.url, token: daemon.token });
    const e = env({ client, daemonUrl: daemon.url, pekHome: daemon.home, cwd: repo });
    registerUser(e, "/old/place/pek/packages/daemon/dist/cli.js");
    mkdirSync(join(repo, ".claude"));
    writeFileSync(
      join(repo, ".claude", "settings.local.json"),
      JSON.stringify({ hooks: { UserPromptSubmit: [{ hooks: [{ type: "command", command: "echo unrelated" }] }] } }),
    );
    writeFileSync(join(repo, ".mcp.json"), JSON.stringify({ mcpServers: { pek: { command: "node", args: [CLI, "mcp"] } } }));

    const checks = await diagnose(e);
    const mcp = checks.find((c) => c.label.startsWith("MCP"));
    expect(mcp?.state).toBe("warn");
    expect(mcp?.lines?.join("\n")).toContain(".mcp.json");
    expect(checks.find((c) => c.label.startsWith("Hook"))).toMatchObject({ state: "warn", lines: [expect.stringContaining("/old/place/")] });
    expect(checks.at(-1)?.label).toMatch(/ingen ennå/);
  });

  it("does not crash on an unreachable origin or a bad url", async () => {
    const daemon = await startDaemon({ resolver: fakeResolver({}) });
    const client = new DaemonClient({ baseUrl: daemon.url, token: daemon.token });
    const e = env({ client, daemonUrl: daemon.url, pekHome: daemon.home, cwd: tempDir() });
    expect((await diagnose(e, "http://localhost:3999/")).map((c) => c.label)).toContainEqual(expect.stringMatching(/localhost:3999: fant ingen dev-server/));
    expect((await diagnose(e, "ikke en url")).map((c) => c.label)).toContain("Ugyldig adresse: ikke en url");
  });
});
