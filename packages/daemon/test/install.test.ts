// `pek install` / `pek uninstall` against a temp CLAUDE_CONFIG_DIR, a temp PEK_HOME and a stub `claude`
// that logs its argv and edits the temp .claude.json like the real one. Never the real home or `claude`.
import { execFileSync, spawn } from "node:child_process";
import { homedir } from "node:os";
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { readToken } from "../src/config.js";
import { DaemonClient } from "../src/client.js";
import { diagnose, findHookRegistrations, findMcpRegistrations } from "../src/doctor.js";
import { formatOutcome, install, uninstall, type InstallEnv } from "../src/install.js";
import { pekEnv, pekHook, pekHookCli, setupCommands, type PekEnv } from "../src/setup.js";
import { SKILL_MARKER, SKILLS, writeSkill } from "../src/skills.js";
import { cleanupAll, tempDir } from "./helpers.js";

afterEach(cleanupAll);

const NODE = "/usr/local/bin/node";
const CLI = "/opt/pek/packages/daemon/dist/cli.js";
const OLD_CLI = "/old/place/pek/packages/daemon/dist/cli.js";
const NOW = new Date(2026, 10, 28, 9, 5, 7);
const BACKUP = "settings.json.pek-backup-20261128-090507";

const ADD = (node = NODE, cli = CLI) => ["mcp", "add", "--scope", "user", "pek", "--", node, cli, "mcp"];
const REMOVE = ["mcp", "remove", "--scope", "user", "pek"];

type StubMode = "ok" | "failing" | "silent";

/** A `claude` that appends its argv to `log` and, for `mcp add/remove`, edits `claudeJson` (paths baked in). */
function stubClaude(log: string, claudeJson: string, mode: StubMode = "ok"): string {
  const bin = join(tempDir("pek-stub-"), "claude");
  writeFileSync(
    bin,
    `#!${process.execPath}
const fs = require("node:fs");
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + "\\n");
if (${JSON.stringify(mode)} === "failing") { process.stderr.write("stub: no network today\\n"); process.exit(1); }
if (${JSON.stringify(mode)} === "silent") process.exit(0);
const file = ${JSON.stringify(claudeJson)};
let config = {};
try { config = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
config.mcpServers = config.mcpServers || {};
if (args[0] === "mcp" && args[1] === "add") {
  // Like commander in the real one: -e takes every value up to the next option, so a name after it is taken too.
  const dash = args.indexOf("--");
  const options = args.slice(2, dash);
  const env = {};
  let name;
  for (let i = 0; i < options.length; i++) {
    if (options[i] === "--scope" || options[i] === "-s") i++;
    else if (options[i] === "-e" || options[i] === "--env") {
      while (i + 1 < options.length && !options[i + 1].startsWith("-")) { const [key, ...value] = options[++i].split("="); env[key] = value.join("="); }
    } else if (name === undefined) name = options[i];
    else { process.stderr.write("error: too many arguments\\n"); process.exit(1); }
  }
  if (name === undefined) { process.stderr.write("error: missing required argument 'name'\\n"); process.exit(1); }
  if (config.mcpServers[name]) { process.stderr.write("MCP server " + name + " already exists in user config\\n"); process.exit(1); }
  config.mcpServers[name] = { type: "stdio", command: args[dash + 1], args: args.slice(dash + 2), env };
} else if (args[0] === "mcp" && args[1] === "remove") {
  const name = args[args.length - 1];
  if (!config.mcpServers[name]) { process.stderr.write("No MCP server found with name: " + name + "\\n"); process.exit(1); }
  delete config.mcpServers[name];
} else process.exit(0);
fs.writeFileSync(file, JSON.stringify(config, null, 2));
`,
  );
  chmodSync(bin, 0o755);
  return bin;
}

interface Fixture {
  env: InstallEnv;
  settings: string;
  calls(): string[][];
}

function fixture(options: { cli?: string; node?: string; claude?: StubMode | "none"; pekEnv?: PekEnv } = {}): Fixture {
  const claudeDir = tempDir("pek-claude-");
  const claudeJson = join(claudeDir, ".claude.json");
  const log = join(tempDir("pek-log-"), "claude.log");
  const claudeBin = options.claude === "none" ? null : stubClaude(log, claudeJson, options.claude);
  const env: InstallEnv = {
    claudeDir,
    claudeJson,
    pekHome: join(tempDir("pek-home-"), "pek"), // does not exist yet: a dry run must not create it
    cli: options.cli ?? CLI,
    node: options.node ?? NODE,
    claudeBin,
    ...(options.pekEnv ? { pekEnv: options.pekEnv } : {}),
    now: () => NOW,
  };
  const calls = () =>
    existsSync(log)
      ? readFileSync(log, "utf8")
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line) as string[])
      : [];
  return { env, settings: join(claudeDir, "settings.json"), calls };
}

/** `pek doctor`'s user-scope shape, written by hand (compact JSON, no trailing newline). */
function registerMcp(f: Fixture, cli: string, node = "/usr/bin/node"): void {
  writeFileSync(f.env.claudeJson, JSON.stringify({ numStartups: 3, mcpServers: { pek: { type: "stdio", command: node, args: [cli, "mcp"], env: {} } } }));
}

const json = (data: unknown) => `${JSON.stringify(data, null, 2)}\n`;
const hookEntry = (command: string, extra: Record<string, unknown> = {}) => ({ type: "command", command, ...extra });

/** Everything in claudeDir, skills included (and the token) with content and mtime: "nothing changed" means this is equal. */
function snapshot(f: Fixture): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (dir: string, prefix: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path, `${prefix}${name}/`);
      else out[`${prefix}${name}`] = `${statSync(path).mtimeMs} ${readFileSync(path, "utf8")}`;
    }
  };
  walk(f.env.claudeDir, "");
  out.token = String(readToken(f.env.pekHome));
  return out;
}

const skillFile = (f: Fixture, name: string) => join(f.env.claudeDir, "skills", name, "SKILL.md");

const backups = (f: Fixture) => readdirSync(f.env.claudeDir).filter((n) => n.includes("pek-backup"));
const modeOf = (path: string) => statSync(path).mode & 0o777;

describe("pek install", () => {
  it("fresh: registers MCP through `claude`, creates settings.json with just the hook, makes the token", async () => {
    const f = fixture();
    const outcome = await install(f.env);
    const report = formatOutcome(outcome);

    expect(outcome.ok).toBe(true);
    expect(f.calls()).toEqual([ADD()]);
    expect(readFileSync(f.settings, "utf8")).toBe(json(setupCommands(NODE, CLI).hookSettings));
    expect(readToken(f.env.pekHome)).toMatch(/^[\w-]{20,}$/);
    expect(backups(f)).toEqual([]); // nothing existed to back up
    expect(report).toContain("✓ MCP: registrert (user scope)");
    expect(report).toContain(`✓ Hook: laget ${f.settings}`);
    expect(report).toContain("pek token");
    expect(report).not.toMatch(/[→✗]/);
    // `pek doctor` sees exactly one of each, pointing here.
    expect(findMcpRegistrations(f.env, null).map((r) => r.command)).toEqual([`${NODE} ${CLI} mcp`]);
    expect(findHookRegistrations(f.env, null).map((r) => r.command)).toEqual([`${NODE} ${CLI} hook`]);
  });

  it("is idempotent: a second run and a dry run change nothing and call no `claude`", async () => {
    const f = fixture();
    await install(f.env);
    const before = snapshot(f);
    const calls = f.calls().length;

    const again = await install(f.env);
    expect(again).toMatchObject({ ok: true, changed: false, summary: "Alt er allerede satt opp." });
    const dry = await install(f.env, { dryRun: true });
    expect(dry).toMatchObject({ ok: true, changed: false, summary: "Alt er allerede satt opp." });
    expect(formatOutcome(dry)).not.toContain("→");
    expect(f.calls()).toHaveLength(calls);
    expect(snapshot(f)).toEqual(before);
  });

  it("counts a hand-made setup (compact JSON, another node) as set up, and leaves it byte for byte", async () => {
    const f = fixture();
    registerMcp(f, CLI, "/usr/bin/node");
    const mine = [{ hooks: [hookEntry(`/usr/bin/node ${CLI} hook`)] }];
    const handMade = JSON.stringify({ model: "opus", hooks: { UserPromptSubmit: mine, Stop: mine } });
    writeFileSync(f.settings, handMade);
    for (const skill of SKILLS) await writeSkill(f.env.claudeDir, skill);
    mkdirSync(f.env.pekHome, { recursive: true });
    writeFileSync(join(f.env.pekHome, "token"), "tok-0123456789abcdef\n");
    const before = snapshot(f);

    expect((await install(f.env, { dryRun: true })).summary).toBe("Alt er allerede satt opp.");
    expect((await install(f.env)).summary).toBe("Alt er allerede satt opp.");
    expect(readFileSync(f.settings, "utf8")).toBe(handMade);
    expect(snapshot(f)).toEqual(before);
    expect(backups(f)).toEqual([]);
    expect(f.calls()).toEqual([]);
  });

  it("adds the Stop hook to a setup from before it (UserPromptSubmit only), and nothing else", async () => {
    const f = fixture();
    registerMcp(f, CLI);
    const m1 = { model: "opus", hooks: { UserPromptSubmit: [{ hooks: [hookEntry(`${NODE} ${CLI} hook`)] }] } };
    writeFileSync(f.settings, json(m1));
    const dry = formatOutcome(await install(f.env, { dryRun: true }));
    expect(dry).toContain(`→ Hook: Stop legges til i ${f.settings}`);
    const outcome = await install(f.env);
    expect(formatOutcome(outcome)).toContain(`✓ Hook: Stop lagt til i ${f.settings}`);
    expect(JSON.parse(readFileSync(f.settings, "utf8"))).toEqual({ ...m1, hooks: { ...m1.hooks, Stop: [{ hooks: [hookEntry(`${NODE} ${CLI} hook`)] }] } });
    expect((await install(f.env)).summary).toBe("Alt er allerede satt opp.");
    // uninstall takes Pek's hook out of both events, and leaves the rest.
    await uninstall(f.env);
    expect(JSON.parse(readFileSync(f.settings, "utf8"))).toEqual({ model: "opus" });
  });

  it("is idempotent with paths that need shell quoting", async () => {
    const f = fixture({ node: "/Applications/My Node/node", cli: "/Users/me/it's here/pek/packages/daemon/dist/cli.js" });
    await install(f.env);
    expect(f.calls()).toEqual([ADD("/Applications/My Node/node", "/Users/me/it's here/pek/packages/daemon/dist/cli.js")]);
    const command = (JSON.parse(readFileSync(f.settings, "utf8")) as { hooks: { UserPromptSubmit: { hooks: { command: string }[] }[] } }).hooks
      .UserPromptSubmit[0]?.hooks[0]?.command;
    expect(command).toBe("'/Applications/My Node/node' '/Users/me/it'\\''s here/pek/packages/daemon/dist/cli.js' hook");
    const before = snapshot(f);
    expect((await install(f.env)).changed).toBe(false);
    expect(f.calls()).toHaveLength(1);
    expect(snapshot(f)).toEqual(before);
    // `pek doctor` agrees: both registered, neither "points at another cli.js" despite the quoting.
    const client = new DaemonClient({ baseUrl: "http://127.0.0.1:9", token: null, timeoutMs: 500 });
    const checks = await diagnose({ ...f.env, client, daemonUrl: "http://127.0.0.1:9", cwd: tempDir() });
    expect(checks.filter((c) => /^(MCP|Hook):/.test(c.label)).map((c) => [c.state, c.label])).toEqual([
      ["ok", "MCP: registrert"],
      ["ok", "Hook: registrert"],
    ]);
  });

  it("moves a stale registration (another cli.js): remove + add, hook command replaced in place, the rest untouched", async () => {
    const f = fixture();
    registerMcp(f, OLD_CLI);
    const original = {
      model: "opus",
      permissions: { allow: ["Bash(ls:*)"], deny: [] },
      hooks: {
        PreToolUse: [{ matcher: "Bash", hooks: [hookEntry("echo pre")] }],
        UserPromptSubmit: [
          { hooks: [hookEntry("echo first")] },
          // Another tool's `cli.js hook`: not Pek's, must never be replaced.
          { hooks: [hookEntry("node /Users/me/.memtool/dist/cli.js hook")] },
          { hooks: [hookEntry("echo sibling"), hookEntry(`/usr/bin/node ${OLD_CLI} hook`, { timeout: 5 })] },
        ],
        Stop: [{ hooks: [hookEntry("say done")] }],
      },
      env: { X: "1" },
    };
    writeFileSync(f.settings, json(original));
    chmodSync(f.settings, 0o640);

    const outcome = await install(f.env);
    expect(outcome.ok).toBe(true);
    expect(f.calls()).toEqual([REMOVE, ADD()]);
    const expected = structuredClone(original);
    const group = expected.hooks.UserPromptSubmit[2];
    if (group?.hooks[1]) group.hooks[1].command = `${NODE} ${CLI} hook`; // timeout kept
    expected.hooks.Stop.push({ hooks: [hookEntry(`${NODE} ${CLI} hook`)] }); // the Stop hook is added next to the user's
    expect(readFileSync(f.settings, "utf8")).toBe(json(expected));
    expect(modeOf(f.settings)).toBe(0o640);
    expect(backups(f)).toEqual([BACKUP]);
    expect(readFileSync(join(f.env.claudeDir, BACKUP), "utf8")).toBe(json(original));
    expect(modeOf(join(f.env.claudeDir, BACKUP))).toBe(0o640);
    expect(formatOutcome(outcome)).toContain(`pekte på ${OLD_CLI}`);
    expect(findMcpRegistrations(f.env, null).map((r) => r.command)).toEqual([`${NODE} ${CLI} mcp`]);
    expect(findHookRegistrations(f.env, null).map((r) => r.command)).toEqual([`${NODE} ${CLI} hook`]);
  });

  it("folds duplicate and stale Pek hooks into one", async () => {
    const f = fixture();
    registerMcp(f, CLI);
    writeFileSync(
      f.settings,
      json({
        hooks: {
          UserPromptSubmit: [
            { hooks: [hookEntry(`/usr/bin/node ${OLD_CLI} hook`)] },
            { hooks: [hookEntry("echo keep"), hookEntry(`${NODE} ${CLI} hook`)] },
            { hooks: [hookEntry(`${NODE} ${CLI} hook`)] },
          ],
        },
      }),
    );
    const outcome = await install(f.env);
    expect(f.calls()).toEqual([]);
    expect(JSON.parse(readFileSync(f.settings, "utf8"))).toEqual({
      hooks: {
        UserPromptSubmit: [{ hooks: [hookEntry("echo keep"), hookEntry(`${NODE} ${CLI} hook`)] }],
        Stop: [{ hooks: [hookEntry(`${NODE} ${CLI} hook`)] }],
      },
    });
    expect(formatOutcome(outcome)).toContain("2 ekstra Pek-hooks fjernet");
  });

  it.each([
    ["not JSON", '{ "hooks": { "UserPromptSubmit": [] } '],
    ["JSON with a comment", '{\n  // mine\n  "model": "opus"\n}\n'],
    ["an empty file", ""],
    ["an array", "[]"],
    ["null", "null"],
    ["hooks that is not an object", '{ "hooks": "on" }'],
    ["UserPromptSubmit that is not a list", '{ "hooks": { "UserPromptSubmit": { "command": "x" } } }'],
  ])("refuses a settings.json that is %s: changes nothing at all, exit non-zero", async (_name, content) => {
    const f = fixture();
    writeFileSync(f.settings, content);
    const before = snapshot(f);
    const outcome = await install(f.env);
    expect(outcome.ok).toBe(false);
    expect(formatOutcome(outcome)).toMatch(/✗ Hook: .*Pek rører den ikke[\s\S]*Ingenting er endret\./);
    expect(readFileSync(f.settings, "utf8")).toBe(content);
    expect(snapshot(f)).toEqual(before);
    expect(backups(f)).toEqual([]);
    expect(f.calls()).toEqual([]); // not even the MCP step: a broken config stops everything
    expect(existsSync(f.env.pekHome)).toBe(false);
    expect((await uninstall(f.env)).ok).toBe(false);
    expect(readFileSync(f.settings, "utf8")).toBe(content);
  });

  it("writes through a symlinked settings.json: the target changes, the link stays a link, the mode is kept", async () => {
    const f = fixture();
    const dotfiles = tempDir("pek-dotfiles-");
    const target = join(dotfiles, "claude-settings.json");
    writeFileSync(target, json({ model: "opus" }));
    chmodSync(target, 0o600);
    symlinkSync(target, f.settings);

    expect((await install(f.env)).ok).toBe(true);
    expect(lstatSync(f.settings).isSymbolicLink()).toBe(true);
    expect(readlinkSync(f.settings)).toBe(target);
    expect(JSON.parse(readFileSync(target, "utf8"))).toEqual({ model: "opus", ...setupCommands(NODE, CLI).hookSettings });
    expect(modeOf(target)).toBe(0o600);
    expect(readdirSync(dotfiles)).toEqual(["claude-settings.json"]); // no tmp or backup left in the target's folder
    expect(backups(f)).toEqual([BACKUP]); // next to the link
    expect(lstatSync(join(f.env.claudeDir, BACKUP)).isFile()).toBe(true);
    expect(readFileSync(join(f.env.claudeDir, BACKUP), "utf8")).toBe(json({ model: "opus" }));
  });

  it("refuses a dangling symlink instead of replacing it", async () => {
    const f = fixture();
    symlinkSync(join(tempDir(), "gone.json"), f.settings);
    const outcome = await install(f.env);
    expect(outcome.ok).toBe(false);
    expect(formatOutcome(outcome)).toContain("symlenke");
    expect(lstatSync(f.settings).isSymbolicLink()).toBe(true);
    expect(f.calls()).toEqual([]);
  });

  it.each([
    ["an edited settings.json", json({ model: "opus" }), "ble endret mens Pek jobbet"],
    ["a settings.json that appears", null, "dukket opp mens Pek jobbet"],
  ])("never overwrites %s written while `claude mcp add` runs", async (_name, before, error) => {
    const f = fixture();
    if (before !== null) writeFileSync(f.settings, before);
    // Claude Code (or the user) writes settings.json during the slow `claude` call, after Pek read it.
    const theirs = json({ model: "sonnet", permissions: { allow: ["Bash(ls)"] } });
    const racing = join(tempDir("pek-stub-"), "claude");
    writeFileSync(
      racing,
      `#!${process.execPath}
require("node:fs").writeFileSync(${JSON.stringify(f.settings)}, ${JSON.stringify(theirs)});
require("node:child_process").execFileSync(${JSON.stringify(f.env.claudeBin)}, process.argv.slice(2), { stdio: "inherit" });
`,
    );
    chmodSync(racing, 0o755);
    const outcome = await install({ ...f.env, claudeBin: racing });
    expect(f.calls()).toEqual([ADD()]);
    expect(outcome.ok).toBe(false);
    expect(formatOutcome(outcome)).toContain(`✗ Hook: `);
    expect(formatOutcome(outcome)).toContain(error);
    expect(readFileSync(f.settings, "utf8")).toBe(theirs);
    expect(backups(f)).toEqual([]);
    // The next run sees their file and adds the hook to it.
    expect((await install(f.env)).ok).toBe(true);
    expect(JSON.parse(readFileSync(f.settings, "utf8"))).toMatchObject({ model: "sonnet", permissions: { allow: ["Bash(ls)"] }, hooks: { Stop: [{}] } });
  });

  it("keeps the mode of a plain settings.json, and backs up only when it changes something", async () => {
    const f = fixture();
    writeFileSync(f.settings, '{"model":"opus"}');
    chmodSync(f.settings, 0o600);
    await install(f.env);
    expect(modeOf(f.settings)).toBe(0o600);
    expect(backups(f)).toEqual([BACKUP]);
    expect(readFileSync(join(f.env.claudeDir, BACKUP), "utf8")).toBe('{"model":"opus"}');
    expect(modeOf(join(f.env.claudeDir, BACKUP))).toBe(0o600);
    expect(readdirSync(f.env.claudeDir).filter((n) => n.endsWith(".tmp"))).toEqual([]);
    await install(f.env);
    expect(backups(f)).toEqual([BACKUP]);
  });

  it("--dry-run lists what would change and writes nothing, calls no `claude`", async () => {
    const fresh = fixture();
    const outcome = await install(fresh.env, { dryRun: true });
    const report = formatOutcome(outcome);
    expect(outcome).toMatchObject({ ok: true, changed: true });
    expect(report).toContain("→ MCP: ikke registrert. Kjører:");
    expect(report).toContain(`    claude mcp add --scope user pek -- ${NODE} ${CLI} mcp`);
    expect(report).toContain(`→ Hook: ${fresh.settings} lages med hookene`);
    expect(report).toContain("→ Token: lages i");
    expect(report).toContain("Tørrkjøring: ingenting er endret. Kjør `pek install` for å gjøre det.");
    expect(readdirSync(fresh.env.claudeDir)).toEqual([]);
    expect(existsSync(fresh.env.pekHome)).toBe(false);
    expect(fresh.calls()).toEqual([]);

    const stale = fixture();
    registerMcp(stale, OLD_CLI);
    writeFileSync(stale.settings, json({ hooks: { UserPromptSubmit: [{ hooks: [hookEntry(`node ${OLD_CLI} hook`)] }] } }));
    const before = snapshot(stale);
    const staleReport = formatOutcome(await install(stale.env, { dryRun: true }));
    expect(staleReport).toContain("    claude mcp remove --scope user pek");
    expect(staleReport).toContain(`→ Hook: pekte på ${OLD_CLI}, oppdateres; Stop legges til i ${stale.settings}`);
    expect(snapshot(stale)).toEqual(before);
    expect(stale.calls()).toEqual([]);
  });

  it("without `claude`: says how to register MCP by hand, still installs the hook, exits non-zero", async () => {
    const f = fixture({ claude: "none" });
    const outcome = await install(f.env);
    const report = formatOutcome(outcome);
    expect(outcome.ok).toBe(false);
    expect(report).toContain("✗ MCP: ikke registrert, og fant ikke `claude` på PATH. Kjør selv:");
    expect(report).toContain(`    claude mcp add --scope user pek -- ${NODE} ${CLI} mcp`);
    expect(report).toContain("Ikke helt ferdig");
    expect(readFileSync(f.settings, "utf8")).toBe(json(setupCommands(NODE, CLI).hookSettings));
    expect(readToken(f.env.pekHome)).toBeTruthy();
    // The dry run says the same (it would fail too).
    expect((await install(f.env, { dryRun: true })).ok).toBe(false);
  });

  it("reports a failing `claude`, and one that says ok but registers nothing", async () => {
    const failing = fixture({ claude: "failing" });
    const outcome = await install(failing.env);
    expect(outcome.ok).toBe(false);
    expect(formatOutcome(outcome)).toMatch(/✗ MCP: `claude mcp add` feilet\n {4}stub: no network today\n {4}Kjør selv: claude mcp add/);
    expect(existsSync(failing.settings)).toBe(true); // the hook is independent of the MCP step

    const silent = fixture({ claude: "silent" });
    const lying = await install(silent.env);
    expect(lying.ok).toBe(false);
    expect(formatOutcome(lying)).toContain("svarte ok, men registreringen står ikke i");
  });

  it("leaves a `pek` registration that is not Pek's cli.js alone", async () => {
    const f = fixture();
    writeFileSync(f.env.claudeJson, JSON.stringify({ mcpServers: { pek: { type: "stdio", command: "npx", args: ["-y", "someone-elses-pek"] } } }));
    const outcome = await install(f.env);
    expect(outcome.ok).toBe(false);
    expect(formatOutcome(outcome)).toContain("✗ MCP: «pek» er registrert med en annen kommando");
    expect(f.calls()).toEqual([]);
  });
});

describe("pek uninstall", () => {
  it("removes only this pek's MCP registration and hook commands, keeps everything else and the token", async () => {
    const f = fixture();
    await install(f.env);
    const token = readToken(f.env.pekHome);
    const original = {
      model: "opus",
      hooks: {
        PreToolUse: [{ matcher: "Bash", hooks: [hookEntry("echo pre")] }],
        UserPromptSubmit: [
          { hooks: [hookEntry("echo first")] },
          { hooks: [hookEntry(`${NODE} ${CLI} hook`)] },
          { hooks: [hookEntry("echo sibling"), hookEntry(`'${NODE}' "${CLI}" hook`)] },
        ],
      },
    };
    writeFileSync(f.settings, json(original));

    const outcome = await uninstall(f.env);
    expect(outcome.ok).toBe(true);
    expect(f.calls()).toEqual([ADD(), REMOVE]);
    expect(findMcpRegistrations(f.env, null)).toEqual([]);
    expect(JSON.parse(readFileSync(f.settings, "utf8"))).toEqual({
      model: "opus",
      hooks: {
        PreToolUse: [{ matcher: "Bash", hooks: [hookEntry("echo pre")] }],
        UserPromptSubmit: [{ hooks: [hookEntry("echo first")] }, { hooks: [hookEntry("echo sibling")] }],
      },
    });
    expect(backups(f)).toEqual([BACKUP]);
    expect(readFileSync(join(f.env.claudeDir, BACKUP), "utf8")).toBe(json(original));
    expect(readToken(f.env.pekHome)).toBe(token);
    expect(formatOutcome(outcome)).toContain("Token og");

    // A second run has nothing left to do.
    const before = snapshot(f);
    expect((await uninstall(f.env)).summary).toBe("Ingenting å fjerne.");
    expect(snapshot(f)).toEqual(before);
    expect(f.calls()).toHaveLength(2);
  });

  it("after a fresh install, leaves an empty settings object (empty lists and `hooks` are dropped)", async () => {
    const f = fixture();
    await install(f.env);
    await uninstall(f.env);
    expect(readFileSync(f.settings, "utf8")).toBe("{}\n");
    expect(backups(f)).toEqual([BACKUP]);
  });

  it("leaves a registration and a hook that point at another cli.js (e.g. the main checkout, run from a worktree)", async () => {
    const f = fixture();
    registerMcp(f, OLD_CLI);
    writeFileSync(f.settings, json({ hooks: { UserPromptSubmit: [{ hooks: [hookEntry(`/usr/bin/node ${OLD_CLI} hook`)] }] } }));
    const before = snapshot(f);

    const outcome = await uninstall(f.env);
    const report = formatOutcome(outcome);
    expect(outcome).toMatchObject({ ok: true, changed: false, summary: "Ingenting å fjerne." });
    expect(report).toContain("MCP: «pek» peker på en annen kommando, så Pek lar den stå");
    expect(report).toContain(`Lar stå: Pek-hook for en annen cli.js (${OLD_CLI})`);
    expect(f.calls()).toEqual([]);
    expect(snapshot(f)).toEqual(before);
  });

  it("--dry-run writes nothing and calls no `claude`", async () => {
    const f = fixture();
    await install(f.env);
    const before = snapshot(f);
    const outcome = await uninstall(f.env, { dryRun: true });
    const report = formatOutcome(outcome);
    expect(report).toContain("→ MCP: fjernes. Kjører:");
    expect(report).toContain(`→ Hook: fjernes fra ${f.settings}`);
    expect(report).toContain("Tørrkjøring: ingenting er endret. Kjør `pek uninstall` for å gjøre det.");
    expect(snapshot(f)).toEqual(before);
    expect(f.calls()).toEqual([ADD()]);
  });
});

describe("skills (plan §7.11)", () => {
  it("install writes pek-reference and pek-inspire with the marker; a second run leaves them", async () => {
    const f = fixture();
    const report = formatOutcome(await install(f.env));
    for (const skill of SKILLS) {
      expect(report).toContain(`✓ Skill ${skill.name}: lagt i ${skillFile(f, skill.name)}`);
      const text = readFileSync(skillFile(f, skill.name), "utf8");
      expect(text).toBe(skill.content);
      expect(text).toContain(SKILL_MARKER);
    }
    expect(readFileSync(skillFile(f, "pek-reference"), "utf8")).toMatch(/^---\nname: pek-reference\ndescription: /);
    expect(readFileSync(skillFile(f, "pek-inspire"), "utf8")).toContain("disable-model-invocation: true");
    expect(formatOutcome(await install(f.env))).toContain(`✓ Skill pek-reference: står i ${skillFile(f, "pek-reference")}`);
  });

  it("updates an older Pek skill, but never touches a skill of the user's own with the same name", async () => {
    const f = fixture();
    mkdirSync(join(f.env.claudeDir, "skills", "pek-reference"), { recursive: true });
    writeFileSync(skillFile(f, "pek-reference"), `---\nname: pek-reference\n---\n${SKILL_MARKER}\nold`);
    mkdirSync(join(f.env.claudeDir, "skills", "pek-inspire"), { recursive: true });
    writeFileSync(skillFile(f, "pek-inspire"), "---\nname: pek-inspire\n---\nmy own");
    const dry = formatOutcome(await install(f.env, { dryRun: true }));
    expect(dry).toContain(`→ Skill pek-reference: oppdateres i`);
    expect(readFileSync(skillFile(f, "pek-reference"), "utf8")).toContain("old");
    const outcome = await install(f.env);
    expect(outcome.ok).toBe(false); // the clash is reported
    expect(formatOutcome(outcome)).toContain(`✗ Skill pek-inspire: ${skillFile(f, "pek-inspire")} er en annen skill med samme navn`);
    expect(readFileSync(skillFile(f, "pek-reference"), "utf8")).toBe(SKILLS[0]?.content);
    expect(readFileSync(skillFile(f, "pek-inspire"), "utf8")).toBe("---\nname: pek-inspire\n---\nmy own");
    // uninstall removes ours, keeps theirs.
    const removed = formatOutcome(await uninstall(f.env));
    expect(removed).toContain("✓ Skill pek-reference: fjernet fra");
    expect(existsSync(join(f.env.claudeDir, "skills", "pek-reference"))).toBe(false);
    expect(readFileSync(skillFile(f, "pek-inspire"), "utf8")).toBe("---\nname: pek-inspire\n---\nmy own");
  });

  it("replaces a symlinked SKILL.md instead of writing through it", async () => {
    const f = fixture();
    const elsewhere = join(tempDir(), "target.md");
    writeFileSync(elsewhere, `${SKILL_MARKER} somewhere else`);
    mkdirSync(join(f.env.claudeDir, "skills", "pek-reference"), { recursive: true });
    symlinkSync(elsewhere, skillFile(f, "pek-reference"));
    await install(f.env);
    expect(lstatSync(skillFile(f, "pek-reference")).isSymbolicLink()).toBe(false);
    expect(readFileSync(elsewhere, "utf8")).toBe(`${SKILL_MARKER} somewhere else`);
  });

  it("B2: an unreadable skill or a dangling symlink is someone's, not «missing»: never overwritten", async () => {
    const f = fixture();
    mkdirSync(join(f.env.claudeDir, "skills", "pek-reference"), { recursive: true });
    writeFileSync(skillFile(f, "pek-reference"), "mine");
    chmodSync(skillFile(f, "pek-reference"), 0o000);
    mkdirSync(join(f.env.claudeDir, "skills", "pek-inspire"), { recursive: true });
    symlinkSync(join(tempDir(), "nowhere.md"), skillFile(f, "pek-inspire"));
    const dry = formatOutcome(await install(f.env, { dryRun: true }));
    expect(dry).not.toContain("legges i");
    await install(f.env);
    chmodSync(skillFile(f, "pek-reference"), 0o644);
    expect(readFileSync(skillFile(f, "pek-reference"), "utf8")).toBe("mine");
    expect(lstatSync(skillFile(f, "pek-inspire")).isSymbolicLink()).toBe(true);
  });

  it("B3: the frontmatter is valid YAML: plain keys, and quoted strings that parse", () => {
    for (const skill of SKILLS) {
      const front = /^---\n([\s\S]*?)\n---\n/.exec(skill.content)?.[1];
      expect(front, skill.name).toBeTruthy();
      for (const line of (front ?? "").split("\n")) {
        const match = /^([a-z-]+): (.*)$/.exec(line);
        expect(match, line).toBeTruthy();
        const value = match?.[2] ?? "";
        // Either a bare word YAML reads as is, or a double-quoted string (JSON's are valid YAML).
        if (value.startsWith('"')) expect(() => JSON.parse(value), line).not.toThrow();
        else expect(value, line).toMatch(/^[a-z0-9-]+$/);
      }
    }
    expect(SKILLS[0]?.content).toContain('description: "Use when a Pek pin has references («gjør som dette»: looks');
  });

  it("pek doctor says when the skills are missing", async () => {
    const f = fixture();
    const client = new DaemonClient({ baseUrl: "http://127.0.0.1:9", token: null, timeoutMs: 500 });
    const before = await diagnose({ ...f.env, client, daemonUrl: "http://127.0.0.1:9", cwd: tempDir() });
    expect(before.find((c) => c.label.startsWith("Skills:"))).toMatchObject({ state: "warn", label: "Skills: pek-reference mangler, pek-inspire mangler – kjør `pek install`" });
    await install(f.env);
    const after = await diagnose({ ...f.env, client, daemonUrl: "http://127.0.0.1:9", cwd: tempDir() });
    expect(after.find((c) => c.label.startsWith("Skills:"))).toMatchObject({ state: "ok", label: "Skills: pek-reference, pek-inspire" });
  });
});

describe("pekHookCli", () => {
  it("recognises Pek's hook commands, quoted or not, and nothing else", () => {
    expect(pekHookCli(`/usr/bin/node ${CLI} hook`)).toBe(CLI);
    expect(pekHookCli(`'/Applications/My Node/node' '/Users/me/it'\\''s here/pek/dist/cli.js' hook`)).toBe("/Users/me/it's here/pek/dist/cli.js");
    expect(pekHookCli(`"/usr/bin/node" "/x/@egeiran/pek/dist/cli.js" hook`)).toBe("/x/@egeiran/pek/dist/cli.js");
    expect(pekHookCli("node /code/pointer/packages/daemon/dist/cli.js hook")).toBe("/code/pointer/packages/daemon/dist/cli.js");
    expect(pekHookCli("pek hook")).toBe("pek");
    expect(pekHookCli("/usr/local/bin/pek hook")).toBe("/usr/local/bin/pek");
    expect(pekHookCli("node /weird/cli.js hook", "/weird/cli.js")).toBe("/weird/cli.js");

    expect(pekHookCli("node /Users/me/.memtool/dist/cli.js hook")).toBeNull();
    expect(pekHookCli("echo pek hook")).toBeNull();
    expect(pekHookCli(`node ${CLI} mcp`)).toBeNull();
    expect(pekHookCli(`node ${CLI} hook; rm -rf ~`)).toBeNull();
    expect(pekHookCli(`node ${CLI} hook 2>/dev/null`)).toBeNull();
    expect(pekHookCli(`node $HOME/pek/dist/cli.js hook`)).toBeNull();
  });
});

describe("PEK_PORT/PEK_HOME go with the MCP server and the hook (#40 E)", () => {
  const HOME_WITH_SPACE = "/tmp/pek test/it's home";
  const WANTED: PekEnv = { PEK_PORT: "4848", PEK_HOME: HOME_WITH_SPACE };
  const ADD_WITH = (env: string[]) => ["mcp", "add", "--scope", "user", "pek", ...env.flatMap((e) => ["-e", e]), "--", NODE, CLI, "mcp"];
  const client = new DaemonClient({ baseUrl: "http://127.0.0.1:9", token: null, timeoutMs: 500 });
  const registrationChecks = async (f: Fixture, env: PekEnv) =>
    (await diagnose({ ...f.env, pekEnv: env, client, daemonUrl: "http://127.0.0.1:9", cwd: tempDir() }))
      .filter((c) => /^(MCP|Hook|Stop-hook):/.test(c.label))
      .map((c) => [c.state, c.label]);
  const hookCommands = (f: Fixture) => {
    const hooks = (JSON.parse(readFileSync(f.settings, "utf8")) as { hooks: Record<string, { hooks: { command: string }[] }[]> }).hooks;
    return Object.values(hooks).flatMap((groups) => groups.flatMap((group) => group.hooks.map((hook) => hook.command)));
  };

  it("pekEnv: a valid port and an absolute home, and only when they are not the defaults", () => {
    expect(pekEnv({})).toEqual({});
    expect(pekEnv({ PEK_PORT: "4747", PEK_HOME: join(homedir(), ".pek") })).toEqual({});
    expect(pekEnv({ PEK_PORT: "abc" })).toEqual({});
    expect(pekEnv({ PEK_PORT: "70000" })).toEqual({});
    expect(pekEnv({ PEK_PORT: "4848", PEK_HOME: "rel/home" })).toEqual({ PEK_PORT: "4848", PEK_HOME: join(process.cwd(), "rel/home") });
  });

  it("registers both with them, so a real shell runs the hook with them; a second run changes nothing", async () => {
    const f = fixture({ pekEnv: WANTED });
    const outcome = await install(f.env);
    expect(outcome.ok).toBe(true);
    expect(f.calls()).toEqual([ADD_WITH(["PEK_PORT=4848", `PEK_HOME=${HOME_WITH_SPACE}`])]);
    expect(findMcpRegistrations(f.env, null)).toMatchObject([{ env: WANTED }]);
    const command = `PEK_PORT=4848 PEK_HOME='/tmp/pek test/it'\\''s home' ${NODE} ${CLI} hook`;
    expect(hookCommands(f)).toEqual([command, command]);
    expect(pekHook(command, CLI)).toEqual({ cli: CLI, env: WANTED });
    expect(formatOutcome(outcome)).toContain(`✓ MCP: registrert (user scope, PEK_PORT=4848 PEK_HOME=${HOME_WITH_SPACE})`);

    const again = await install(f.env);
    expect(again).toMatchObject({ ok: true, changed: false });
    expect(f.calls()).toHaveLength(1);
    expect(await registrationChecks(f, WANTED)).toEqual([
      ["ok", "MCP: registrert"],
      ["ok", "Hook: registrert"],
      ["ok", "Stop-hook: registrert"],
    ]);
  });

  it("the hook command is an assignment in sh, not a command named «PEK_HOME=…»", () => {
    const dir = tempDir("pek-env-");
    const script = join(dir, "show env.mjs");
    writeFileSync(script, "process.stdout.write(JSON.stringify([process.env.PEK_PORT, process.env.PEK_HOME, process.argv[2]]));\n");
    const { hookCommand } = setupCommands(process.execPath, script, WANTED);
    expect(JSON.parse(execFileSync("/bin/sh", ["-c", hookCommand], { encoding: "utf8", env: { PATH: process.env.PATH ?? "" } }))).toEqual(["4848", HOME_WITH_SPACE, "hook"]);
  });

  it("follows the installing shell: other values register again, and none put the defaults back", async () => {
    const f = fixture({ pekEnv: { PEK_PORT: "4848" } });
    await install(f.env);
    const moved: InstallEnv = { ...f.env, pekEnv: { PEK_PORT: "4949" } };
    const dry = formatOutcome(await install(moved, { dryRun: true }));
    expect(dry).toContain("→ MCP: registrert med PEK_PORT=4848, men dette skallet har PEK_PORT=4949. Kjører:");
    expect(dry).toContain("→ Hook: kjører med PEK_PORT=4848, får PEK_PORT=4949 i");
    expect(f.calls()).toHaveLength(1);

    const report = formatOutcome(await install(moved));
    expect(report).toContain("✓ MCP: registrert på nytt (user scope, PEK_PORT=4949)");
    expect(f.calls().slice(1)).toEqual([REMOVE, ADD_WITH(["PEK_PORT=4949"])]);
    expect(hookCommands(f)).toEqual([`PEK_PORT=4949 ${NODE} ${CLI} hook`, `PEK_PORT=4949 ${NODE} ${CLI} hook`]); // replaced, not added

    await install({ ...f.env, pekEnv: {} });
    expect(f.calls().slice(3)).toEqual([REMOVE, ADD()]);
    expect(hookCommands(f)).toEqual([`${NODE} ${CLI} hook`, `${NODE} ${CLI} hook`]);
    expect(findMcpRegistrations(f.env, null)).toMatchObject([{ env: {} }]);
  });

  it("pek doctor says when the registered values are not this shell's", async () => {
    const f = fixture({ pekEnv: WANTED });
    await install(f.env);
    const checks = await registrationChecks(f, {});
    expect(checks.map(([state]) => state)).toEqual(["warn", "warn", "warn"]);
    expect(checks[0]?.[1]).toBe(
      `MCP: registrert med PEK_PORT=4848 PEK_HOME=${HOME_WITH_SPACE}, men her er det standard port og hjem, så Claude når en annen daemon enn denne – kjør \`pek install\` med de samme PEK_PORT/PEK_HOME som \`pek start\``,
    );
    expect(checks[1]?.[1]).toMatch(/^Hook: registrert med PEK_PORT=4848 /);
    // And the other way round: registered plainly, but this shell has a port of its own.
    const plain = fixture();
    await install(plain.env);
    expect((await registrationChecks(plain, { PEK_PORT: "4848" }))[0]).toEqual([
      "warn",
      "MCP: registrert med standard port og hjem, men her er det PEK_PORT=4848, så Claude når en annen daemon enn denne – kjør `pek install` med de samme PEK_PORT/PEK_HOME som `pek start`",
    ]);
  });

  it("uninstall removes them whatever values they have", async () => {
    const f = fixture({ pekEnv: WANTED });
    await install(f.env);
    const outcome = await uninstall({ ...f.env, pekEnv: {} });
    expect(outcome.ok).toBe(true);
    expect(f.calls().at(-1)).toEqual(REMOVE);
    expect(findMcpRegistrations(f.env, null)).toEqual([]);
    expect(JSON.parse(readFileSync(f.settings, "utf8"))).toEqual({});
  });

  it("pekHook takes only Pek's own two variables, each once, in front of the command", () => {
    expect(pekHook(`PEK_PORT=4848 node ${CLI} hook`)).toEqual({ cli: CLI, env: { PEK_PORT: "4848" } });
    expect(pekHook(`PEK_HOME=/x PEK_PORT=1 pek hook`)).toEqual({ cli: "pek", env: { PEK_HOME: "/x", PEK_PORT: "1" } });
    expect(pekHook(`FOO=1 node ${CLI} hook`)).toBeNull();
    expect(pekHook(`PEK_PORT=1 PEK_PORT=2 node ${CLI} hook`)).toBeNull();
    expect(pekHook(`PEK_PORT=$X node ${CLI} hook`)).toBeNull();
  });
});

describe("pek install (the built cli)", () => {
  const BUILT = fileURLToPath(new URL("../dist/cli.js", import.meta.url));

  function run(args: string[], env: Record<string, string>): Promise<{ code: number | null; stdout: string; stderr: string }> {
    return new Promise((resolve) => {
      // Only these variables: HOME, CLAUDE_CONFIG_DIR, PEK_HOME and the stub `claude` are all temp.
      const child = spawn(process.execPath, [BUILT, ...args], { env: { PATH: process.env.PATH ?? "", ...env } });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk: Buffer) => (stdout += chunk));
      child.stderr.on("data", (chunk: Buffer) => (stderr += chunk));
      child.on("close", (code) => resolve({ code, stdout, stderr }));
    });
  }

  it("dry run, install, already set up, unknown flag, uninstall", async () => {
    const claudeDir = tempDir("pek-claude-");
    const log = join(tempDir("pek-log-"), "claude.log");
    const env = {
      HOME: tempDir("pek-fakehome-"),
      CLAUDE_CONFIG_DIR: claudeDir,
      PEK_HOME: join(tempDir("pek-home-"), "pek"),
      PEK_CLAUDE_BIN: stubClaude(log, join(claudeDir, ".claude.json")),
    };
    const calls = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l) as string[]) : []);

    const dry = await run(["install", "--dry-run"], env);
    expect(dry).toMatchObject({ code: 0, stderr: "" });
    expect(dry.stdout).toContain("→ MCP: ikke registrert");
    expect(readdirSync(claudeDir)).toEqual([]);
    expect(calls()).toEqual([]);

    const first = await run(["install"], env);
    expect(first).toMatchObject({ code: 0, stderr: "" });
    expect(first.stdout).toContain("Ferdig.");
    // This shell's PEK_HOME goes along (#40 E): the MCP server and the hook find the same token as `pek start` here.
    const addHere = ["mcp", "add", "--scope", "user", "pek", "-e", `PEK_HOME=${env.PEK_HOME}`, "--", process.execPath, BUILT, "mcp"];
    expect(calls()).toEqual([addHere]);
    expect(readFileSync(join(claudeDir, "settings.json"), "utf8")).toBe(json(setupCommands(process.execPath, BUILT, { PEK_HOME: env.PEK_HOME }).hookSettings));
    expect(existsSync(join(env.PEK_HOME, "token"))).toBe(true);

    const again = await run(["install", "--dry-run"], env);
    expect(again).toMatchObject({ code: 0 });
    expect(again.stdout).toContain("Alt er allerede satt opp.");

    const typo = await run(["install", "--dryrun"], env);
    expect(typo.code).toBe(1);
    expect(typo.stderr).toContain("Ukjent valg: --dryrun");
    expect(calls()).toHaveLength(1);

    const removed = await run(["uninstall"], env);
    expect(removed).toMatchObject({ code: 0 });
    expect(calls()).toEqual([addHere, REMOVE]);
    expect(readFileSync(join(claudeDir, "settings.json"), "utf8")).toBe("{}\n");

    const help = await run(["help"], env);
    expect(help.stdout).toMatch(/pek install \[--dry-run\][\s\S]*pek uninstall \[--dry-run\]/);

    // An invalid settings.json: exit 1, the file byte for byte, no `claude` call.
    const broken = { ...env, CLAUDE_CONFIG_DIR: tempDir("pek-claude-") };
    writeFileSync(join(broken.CLAUDE_CONFIG_DIR, "settings.json"), '{ "model": "opus", }');
    const refused = await run(["install"], broken);
    expect(refused.code).toBe(1);
    expect(refused.stdout).toContain("ikke gyldig JSON");
    expect(readFileSync(join(broken.CLAUDE_CONFIG_DIR, "settings.json"), "utf8")).toBe('{ "model": "opus", }');
    expect(readdirSync(broken.CLAUDE_CONFIG_DIR)).toEqual(["settings.json"]);
    expect(calls()).toHaveLength(2);

    // No `claude` anywhere (empty PATH dir, no PEK_CLAUDE_BIN): exit 1, but the hook is in.
    const bare = { HOME: env.HOME, CLAUDE_CONFIG_DIR: tempDir("pek-claude-"), PEK_HOME: env.PEK_HOME, PATH: tempDir("pek-path-") };
    const noClaude = await new Promise<{ code: number | null; stdout: string }>((resolve) => {
      const child = spawn(process.execPath, [BUILT, "install"], { env: bare });
      let stdout = "";
      child.stdout.on("data", (chunk: Buffer) => (stdout += chunk));
      child.on("close", (code) => resolve({ code, stdout }));
    });
    expect(noClaude.code).toBe(1);
    expect(noClaude.stdout).toContain("fant ikke `claude` på PATH");
    expect(noClaude.stdout).toContain(`pek -e PEK_HOME=${env.PEK_HOME} --`); // the command to run by hand has it too
    expect(readFileSync(join(bare.CLAUDE_CONFIG_DIR, "settings.json"), "utf8")).toBe(json(setupCommands(process.execPath, BUILT, { PEK_HOME: env.PEK_HOME }).hookSettings));
  });
});
