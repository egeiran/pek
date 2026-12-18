// `pek install` / `pek uninstall`: registers Pek in Claude Code and removes it again (plan §4.2, §8).
// The MCP server goes in only through the `claude` CLI: Pek never edits ~/.claude.json itself.
// The hook goes in <claudeDir>/settings.json, edited structurally: every other key and hook is kept,
// a file that is not a JSON object is never touched, and a change is backed up and written atomically.
// Everything is planned (read-only) first; --dry-run stops there, and so does a settings.json Pek won't touch.
import { execFile } from "node:child_process";
import { chmodSync, lstatSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync, type Stats } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { pekHome as defaultPekHome, ensureToken, readToken, tokenPath } from "./config.js";
import { claudePaths, findMcpRegistrations, isRecord } from "./doctor.js";
import { writeFileAtomic } from "./fs-util.js";
import { markLine } from "./marks.js";
import { findClaudeBin } from "./sessions.js";
import { removeSkill, SKILLS, skillState, writeSkill } from "./skills.js";
import { envText, HOOK_EVENTS, pekEnv, pekHook, sameEnv, setupCommands, thisCli, type PekEnv } from "./setup.js";

export interface InstallEnv {
  /** ~/.claude, or CLAUDE_CONFIG_DIR: the hook goes in settings.json here. */
  claudeDir: string;
  /** ~/.claude.json, or $CLAUDE_CONFIG_DIR/.claude.json: only read, to see what `claude mcp` has registered. */
  claudeJson: string;
  pekHome: string;
  /** This cli.js: what the MCP server and the hook should run. */
  cli: string;
  /** The node that runs it (absolute, plan §4.2). */
  node: string;
  /** `claude` (findClaudeBin, so PEK_CLAUDE_BIN works), or null when there is none. */
  claudeBin: string | null;
  /**
   * PEK_PORT/PEK_HOME of the installing shell (pekEnv, #40 E): the MCP server and the hook run with them, so Claude
   * reaches a daemon on another port or home. Absent: none, the defaults.
   */
  pekEnv?: PekEnv;
  now?: () => Date;
}

export function defaultInstallEnv(): InstallEnv {
  return { ...claudePaths(), pekHome: defaultPekHome(), cli: thisCli(), node: process.execPath, claudeBin: findClaudeBin(), pekEnv: pekEnv() };
}

export type StepMark = "ok" | "change" | "fail";
export interface Step {
  /** ✓ done or already fine, → would change (dry run), ✗ failed or refused. */
  mark: StepMark;
  text: string;
  lines?: string[];
  /** An ✓ that changed something. */
  changed?: boolean;
}
export interface Outcome {
  steps: Step[];
  /** No ✗. */
  ok: boolean;
  /** Something was changed (or, in a dry run, would be). */
  changed: boolean;
  summary: string;
}

export function formatOutcome(outcome: Outcome): string {
  const steps = outcome.steps.map((s) => markLine(s.mark, s.text, s.lines));
  return `${[...steps, outcome.summary].join("\n")}\n`;
}

const short = (path: string) => (path.startsWith(`${homedir()}/`) ? `~${path.slice(homedir().length)}` : path);
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const errorCode = (error: unknown) => (error as NodeJS.ErrnoException | undefined)?.code;

// ---------- MCP (through `claude mcp`) ----------

type McpState =
  | { kind: "none" }
  | { kind: "here"; command: string }
  /** This cli.js, with other PEK_PORT/PEK_HOME than the installing shell (#40 E): re-register. */
  | { kind: "env"; command: string; env: Record<string, string> }
  /** Pek, from another checkout or build: re-register. */
  | { kind: "other"; command: string }
  /** Something else called `pek` (no cli.js): never replaced. */
  | { kind: "foreign"; command: string };

/**
 * The user-scope `pek` registration. The cli.js and PEK_PORT/PEK_HOME decide "here": another node path is fine (as
 * in doctor).
 */
function mcpState(env: InstallEnv): McpState {
  const user = findMcpRegistrations(env, null)[0];
  if (!user) return { kind: "none" };
  const { command } = user;
  if (` ${command} `.includes(` ${env.cli} `)) return sameEnv(user.env, env.pekEnv ?? {}) ? { kind: "here", command } : { kind: "env", command, env: user.env };
  if (command.includes("cli.js") || /(^|\/)pek$/.test(command.split(" ")[0] ?? "")) return { kind: "other", command };
  return { kind: "foreign", command };
}

function runClaude(bin: string, args: string[]): Promise<{ ok: boolean; output: string }> {
  return new Promise((resolve) => {
    const child = execFile(bin, args, { timeout: 60_000 }, (error, stdout, stderr) =>
      resolve({ ok: !error, output: `${stderr}${stdout}`.trim() || (error ? message(error) : "") }),
    );
    child.stdin?.end();
  });
}

const firstLines = (text: string) => text.split("\n").filter(Boolean).slice(0, 3);

// ---------- The hook (in settings.json) ----------

interface SettingsFile {
  /** <claudeDir>/settings.json, as the user knows it. */
  path: string;
  /** Where to write: the symlink's target if it is one (a rename would replace the link). */
  target: string;
  /** null: the file does not exist. */
  bytes: string | null;
  mode: number | null;
  data: Record<string, unknown>;
}

type Loaded = { ok: true; file: SettingsFile } | { ok: false; step: Step };

const refuse = (text: string, lines?: string[]): { ok: false; step: Step } => ({ ok: false, step: { mark: "fail", text, lines } });

/** Reads settings.json; anything Pek can't edit without guessing (not JSON, odd shape, dangling link) is refused. */
function loadSettings(claudeDir: string): Loaded {
  const path = join(claudeDir, "settings.json");
  let info: Stats | null = null;
  try {
    info = lstatSync(path);
  } catch (error) {
    if (errorCode(error) !== "ENOENT") return refuse(`Hook: kan ikke lese ${short(path)}: ${message(error)}`);
  }
  if (!info) return { ok: true, file: { path, target: path, bytes: null, mode: null, data: {} } };
  let target = path;
  if (info.isSymbolicLink()) {
    try {
      target = realpathSync(path);
    } catch (error) {
      return refuse(
        errorCode(error) === "ENOENT"
          ? `Hook: ${short(path)} er en symlenke som ikke peker på noen fil, så Pek rører den ikke`
          : `Hook: kan ikke lese ${short(path)}: ${message(error)}`,
      );
    }
  }
  let bytes: string;
  let mode: number;
  try {
    bytes = readFileSync(target, "utf8");
    mode = statSync(target).mode & 0o7777;
  } catch (error) {
    return refuse(`Hook: kan ikke lese ${short(path)}: ${message(error)}`);
  }
  const fix = "Rett filen (eller legg inn hooken selv, se `pek setup`) og kjør kommandoen igjen.";
  let data: unknown;
  try {
    data = JSON.parse(bytes);
  } catch (error) {
    return refuse(`Hook: ${short(path)} er ikke gyldig JSON, så Pek rører den ikke`, [message(error), fix]);
  }
  if (!isRecord(data)) return refuse(`Hook: ${short(path)} er ikke et JSON-objekt, så Pek rører den ikke`, [fix]);
  const hooks = data.hooks;
  if (hooks !== undefined && !isRecord(hooks)) return refuse(`Hook: "hooks" i ${short(path)} er ikke et objekt, så Pek rører den ikke`, [fix]);
  for (const event of HOOK_EVENTS) {
    if (hooks?.[event] !== undefined && !Array.isArray(hooks[event])) {
      return refuse(`Hook: "hooks.${event}" i ${short(path)} er ikke en liste, så Pek rører den ikke`, [fix]);
    }
  }
  return { ok: true, file: { path, target, bytes, mode, data } };
}

interface Found {
  entry: Record<string, unknown>;
  /** The cli.js (or `pek`) the command runs. */
  cli: string;
  /** PEK_PORT/PEK_HOME set in front of it (#40 E). */
  env: PekEnv;
}

type HookEvent = (typeof HOOK_EVENTS)[number];

/** Pek's commands among one event's hooks, in order. Malformed groups are skipped, never touched. */
function scanHooks(data: Record<string, unknown>, self: string, event: HookEvent): Found[] {
  const groups = isRecord(data.hooks) ? data.hooks[event] : undefined;
  const found: Found[] = [];
  if (!Array.isArray(groups)) return found;
  for (const group of groups) {
    if (!isRecord(group) || !Array.isArray(group.hooks)) continue;
    for (const entry of group.hooks) {
      if (!isRecord(entry) || typeof entry.command !== "string") continue;
      const pek = pekHook(entry.command, self);
      if (pek) found.push({ entry, ...pek });
    }
  }
  return found;
}

/** Removes the given entries; a group, the event's list or `hooks` that became empty goes too. */
function removeEntries(data: Record<string, unknown>, entries: Set<unknown>, event: HookEvent): void {
  const hooks = data.hooks;
  if (!isRecord(hooks) || !Array.isArray(hooks[event])) return;
  const kept: unknown[] = [];
  for (const group of hooks[event] as unknown[]) {
    if (isRecord(group) && Array.isArray(group.hooks) && group.hooks.some((h) => entries.has(h))) {
      const rest = group.hooks.filter((h) => !entries.has(h));
      if (rest.length === 0) continue;
      group.hooks = rest;
    }
    kept.push(group);
  }
  if (kept.length) hooks[event] = kept;
  else delete hooks[event];
  if (Object.keys(hooks).length === 0) delete data.hooks;
}

interface HookPlan {
  /** The file's next content, or null when nothing changes. */
  next: string | null;
  /** The cli.js a replaced Pek hook pointed at. */
  replaced?: string;
  /** Further Pek hooks (duplicates, other checkouts) that install folds into one. */
  extra: number;
  /** Pek hooks for another cli.js that uninstall leaves alone. */
  others: string[];
  /** Events that get Pek's hook for the first time (e.g. Stop, added in M2). */
  added: HookEvent[];
  /** A hook here that ran with other PEK_PORT/PEK_HOME (#40 E): what it had. */
  env?: PekEnv;
}

const serialize = (data: unknown) => `${JSON.stringify(data, null, 2)}\n`;

/**
 * Exactly one Pek hook per event (plan §8: UserPromptSubmit and Stop), pointing here. Decided on the
 * parsed structure: a hand-written file that has them is left byte for byte.
 */
function planInstallHook(file: SettingsFile, env: InstallEnv): HookPlan {
  const data = structuredClone(file.data);
  const wanted = env.pekEnv ?? {};
  const { hookCommand } = setupCommands(env.node, env.cli, wanted);
  const plan: HookPlan = { next: null, extra: 0, others: [], added: [] };
  let changed = false;
  for (const event of HOOK_EVENTS) {
    const found = scanHooks(data, env.cli, event);
    if (found.length === 0) {
      const hooks = (data.hooks ??= {}) as Record<string, unknown>; // loadSettings checked: undefined or an object
      const groups = (hooks[event] ??= []) as unknown[]; // and this: undefined or a list
      groups.push({ hooks: [{ type: "command", command: hookCommand }] });
      plan.added.push(event);
      changed = true;
      continue;
    }
    // Keep the first one that already points here (with this shell's PEK_PORT/PEK_HOME if there is one), else change
    // the first one in place (its other fields stay).
    const keep = found.find((f) => f.cli === env.cli && sameEnv(f.env, wanted)) ?? found.find((f) => f.cli === env.cli) ?? (found[0] as Found);
    const extra = found.filter((f) => f !== keep);
    if (keep.cli !== env.cli) {
      plan.replaced ??= keep.cli;
      keep.entry.command = hookCommand;
      changed = true;
    } else if (!sameEnv(keep.env, wanted)) {
      plan.env ??= keep.env;
      keep.entry.command = hookCommand;
      changed = true;
    }
    if (extra.length) {
      removeEntries(data, new Set(extra.map((f) => f.entry)), event);
      plan.extra += extra.length;
      changed = true;
    }
  }
  if (changed) plan.next = serialize(data);
  return plan;
}

function planUninstallHook(file: SettingsFile, env: InstallEnv): HookPlan {
  const data = structuredClone(file.data);
  const plan: HookPlan = { next: null, extra: 0, others: [], added: [] };
  let changed = false;
  for (const event of HOOK_EVENTS) {
    const found = scanHooks(data, env.cli, event);
    const mine = found.filter((f) => f.cli === env.cli);
    for (const other of found) if (other.cli !== env.cli && !plan.others.includes(other.cli)) plan.others.push(other.cli);
    if (!mine.length) continue;
    removeEntries(data, new Set(mine.map((f) => f.entry)), event);
    changed = true;
  }
  if (changed) plan.next = serialize(data);
  return plan;
}

/** «UserPromptSubmit og Stop lagt til», «pekte på …, oppdatert»: what the hook step did or will do. */
function hookChange(file: SettingsFile, hook: HookPlan, where: string, future: boolean, wanted: PekEnv): string {
  if (file.bytes === null) return future ? `${where} lages med hookene` : `laget ${where}`;
  const parts: string[] = [];
  if (hook.replaced) parts.push(future ? `pekte på ${hook.replaced}, oppdateres` : `oppdatert (pekte på ${hook.replaced})`);
  if (hook.env) parts.push(`${future ? "kjører" : "kjørte"} med ${envText(hook.env)}, ${future ? "får" : "fikk"} ${envText(wanted)}`);
  if (hook.added.length) parts.push(`${hook.added.join(" og ")} ${future ? "legges til" : "lagt til"}`);
  return `${parts.join("; ") || (future ? "ryddes" : "ryddet")} i ${where}`;
}

function stamp(date: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
}

/** settings.json.pek-backup-<YYYYMMDD-HHMMSS> next to settings.json (next to a link, not in its target's folder), same mode. */
function writeBackup(file: SettingsFile, bytes: string, now: Date): string {
  const base = `${file.path}.pek-backup-${stamp(now)}`;
  const mode = file.mode ?? 0o600;
  for (let n = 1; ; n++) {
    const path = n === 1 ? base : `${base}-${n}`;
    try {
      writeFileSync(path, bytes, { flag: "wx", mode });
      chmodSync(path, mode);
      return path;
    } catch (error) {
      if (errorCode(error) !== "EEXIST" || n >= 100) throw error;
    }
  }
}

/** Writes the planned content; returns the backup's path (null for a new file). */
async function writeSettings(file: SettingsFile, next: string, now: Date): Promise<string | null> {
  if (file.bytes === null) {
    let appeared = true;
    try {
      lstatSync(file.path);
    } catch {
      appeared = false;
    }
    if (appeared) throw new Error(`${short(file.path)} dukket opp mens Pek jobbet – kjør kommandoen igjen`);
    mkdirSync(dirname(file.path), { recursive: true });
    await writeFileAtomic(file.path, next);
    return null;
  }
  // Claude Code (or the user) may have written it since it was read: never overwrite that.
  const current = readFileSync(file.target, "utf8");
  if (current !== file.bytes) throw new Error(`${short(file.path)} ble endret mens Pek jobbet – kjør kommandoen igjen`);
  const backup = writeBackup(file, current, now);
  await writeFileAtomic(file.target, next, file.mode === null ? {} : { mode: file.mode });
  return backup;
}

// ---------- install / uninstall ----------

type Command = "install" | "uninstall";

function summarize(steps: Step[], dryRun: boolean, command: Command): Outcome {
  const ok = !steps.some((s) => s.mark === "fail");
  const changed = steps.some((s) => s.mark === "change" || s.changed);
  const nothing = command === "install" ? "Alt er allerede satt opp." : "Ingenting å fjerne.";
  let summary: string;
  if (dryRun) summary = !changed && ok ? nothing : `Tørrkjøring: ingenting er endret.${changed ? ` Kjør \`pek ${command}\` for å gjøre det.` : ""}`;
  else if (!ok) summary = "Ikke helt ferdig: se ✗ over.";
  else summary = changed ? "Ferdig. Claude Code-økter som allerede kjører, må startes på nytt for å få det med seg." : nothing;
  return { steps, ok, changed, summary };
}

const refused = (step: Step): Outcome => ({ steps: [step], ok: false, changed: false, summary: "Ingenting er endret." });

export async function install(env: InstallEnv, options: { dryRun?: boolean } = {}): Promise<Outcome> {
  const dryRun = options.dryRun ?? false;
  // The installing shell's PEK_PORT/PEK_HOME (#40 E): the registration follows them, also back to the defaults.
  const wanted = env.pekEnv ?? {};
  const commands = setupCommands(env.node, env.cli, wanted);
  const withEnv = Object.keys(wanted).length ? `, ${envText(wanted)}` : "";

  // Plan (read only). A settings.json Pek won't edit stops everything: then nothing is changed at all.
  const settings = loadSettings(env.claudeDir);
  if (!settings.ok) return refused(settings.step);
  const file = settings.file;
  const mcp = mcpState(env);
  const hook = planInstallHook(file, env);
  const token = readToken(env.pekHome);
  const steps: Step[] = [];

  // 1. MCP
  if (mcp.kind === "here") {
    steps.push({ mark: "ok", text: `MCP: registrert (user scope${withEnv})` });
  } else if (mcp.kind === "foreign") {
    steps.push({
      mark: "fail",
      text: "MCP: «pek» er registrert med en annen kommando, så Pek lar den stå",
      lines: [mcp.command, `Fjern den selv med \`${commands.mcpRemove}\` og kjør \`pek install\` igjen.`],
    });
  } else {
    const replace = mcp.kind === "other" || mcp.kind === "env";
    const manual = replace ? [commands.mcpRemove, commands.mcpAdd] : [commands.mcpAdd];
    const what =
      mcp.kind === "other"
        ? `MCP: «pek» peker på en annen cli.js (${mcp.command})`
        : mcp.kind === "env"
          ? `MCP: registrert med ${envText(mcp.env)}, men dette skallet har ${envText(wanted)}`
          : "MCP: ikke registrert";
    if (!env.claudeBin) steps.push({ mark: "fail", text: `${what}, og fant ikke \`claude\` på PATH. Kjør selv:`, lines: manual });
    else if (dryRun) steps.push({ mark: "change", text: `${what}. Kjører:`, lines: manual });
    else steps.push(await registerMcp(env.claudeBin, env, mcp.kind === "none" ? null : mcp.kind, commands, withEnv));
  }

  // 2. Hook
  const where = short(file.path);
  const extra = hook.extra ? ` (${hook.extra} ekstra Pek-hook${hook.extra > 1 ? "s" : ""} ${dryRun ? "fjernes" : "fjernet"})` : "";
  if (hook.next === null) {
    steps.push({ mark: "ok", text: `Hook: står i ${where} (${HOOK_EVENTS.join(" og ")}${withEnv})` });
  } else if (dryRun) {
    steps.push({ mark: "change", text: `Hook: ${hookChange(file, hook, where, true, wanted)}${extra}` });
  } else {
    try {
      const backup = await writeSettings(file, hook.next, now(env));
      const text = hookChange(file, hook, where, false, wanted);
      steps.push({ mark: "ok", changed: true, text: `Hook: ${text}${extra}`, lines: backup ? [`Backup: ${short(backup)}`] : undefined });
    } catch (error) {
      steps.push({ mark: "fail", text: `Hook: ${message(error)}` });
    }
  }

  // 3. Skills (plan §7.11): ours are written or updated; a skill of the user's own with the same name stays.
  for (const skill of SKILLS) {
    const state = await skillState(env.claudeDir, skill);
    const where = short(join(env.claudeDir, "skills", skill.name, "SKILL.md"));
    if (state === "current") steps.push({ mark: "ok", text: `Skill ${skill.name}: står i ${where}` });
    else if (state === "foreign") {
      steps.push({
        mark: "fail",
        text: `Skill ${skill.name}: ${where} er en annen skill med samme navn (eller en Pek ikke kan lese), så Pek lar den stå`,
        lines: [`Gi din egen et annet navn, eller slett den, og kjør \`pek install\` igjen.`],
      });
    }
    else if (dryRun) steps.push({ mark: "change", text: `Skill ${skill.name}: ${state === "missing" ? "legges i" : "oppdateres i"} ${where}` });
    else {
      try {
        await writeSkill(env.claudeDir, skill);
        steps.push({ mark: "ok", changed: true, text: `Skill ${skill.name}: ${state === "missing" ? "lagt i" : "oppdatert i"} ${where}` });
      } catch (error) {
        steps.push({ mark: "fail", text: `Skill ${skill.name}: ${message(error)}` });
      }
    }
  }

  // 4. Token
  const paste = "Kjør `pek token` og lim det inn i extensionens innstillinger.";
  const tokenFile = short(tokenPath(env.pekHome));
  if (token) {
    steps.push({ mark: "ok", text: `Token: ${tokenFile}. ${paste}` });
  } else if (dryRun) {
    steps.push({ mark: "change", text: `Token: lages i ${tokenFile}. ${paste}` });
  } else {
    try {
      ensureToken(env.pekHome);
      steps.push({ mark: "ok", changed: true, text: `Token: laget ${tokenFile}. ${paste}` });
    } catch (error) {
      steps.push({ mark: "fail", text: `Token: ${message(error)}` });
    }
  }

  return summarize(steps, dryRun, "install");
}

const now = (env: InstallEnv) => env.now?.() ?? new Date();

/** `replace`: why the registration there goes first (another cli.js, or other PEK_PORT/PEK_HOME); null: there is none. */
async function registerMcp(bin: string, env: InstallEnv, replace: "other" | "env" | null, commands: ReturnType<typeof setupCommands>, withEnv: string): Promise<Step> {
  if (replace) {
    const removed = await runClaude(bin, commands.mcpRemoveArgs);
    if (!removed.ok) {
      return { mark: "fail", text: "MCP: `claude mcp remove` feilet", lines: [...firstLines(removed.output), `Kjør selv: ${commands.mcpRemove} && ${commands.mcpAdd}`] };
    }
  }
  const added = await runClaude(bin, commands.mcpAddArgs);
  if (!added.ok) return { mark: "fail", text: "MCP: `claude mcp add` feilet", lines: [...firstLines(added.output), `Kjør selv: ${commands.mcpAdd}`] };
  // `pek doctor` and the next `pek install` read the registration from claudeJson: it has to be there.
  if (mcpState(env).kind !== "here") {
    return {
      mark: "fail",
      text: `MCP: \`claude mcp add\` svarte ok, men registreringen står ikke i ${short(env.claudeJson)}`,
      lines: ["Sjekk med `claude mcp list` og `pek doctor`."],
    };
  }
  const done = replace === "other" ? "flyttet til denne cli.js" : replace === "env" ? "registrert på nytt" : "registrert";
  return { mark: "ok", changed: true, text: `MCP: ${done} (user scope${withEnv})` };
}

export async function uninstall(env: InstallEnv, options: { dryRun?: boolean } = {}): Promise<Outcome> {
  const dryRun = options.dryRun ?? false;
  const commands = setupCommands(env.node, env.cli);

  const settings = loadSettings(env.claudeDir);
  if (!settings.ok) return refused(settings.step);
  const file = settings.file;
  const mcp = mcpState(env);
  const hook = planUninstallHook(file, env);
  const steps: Step[] = [];

  // 1. MCP: only a registration that runs this cli.js, whatever PEK_PORT/PEK_HOME it has (another checkout's stays).
  if (mcp.kind === "none") {
    steps.push({ mark: "ok", text: "MCP: ikke registrert" });
  } else if (mcp.kind !== "here" && mcp.kind !== "env") {
    steps.push({ mark: "ok", text: "MCP: «pek» peker på en annen kommando, så Pek lar den stå", lines: [mcp.command] });
  } else if (!env.claudeBin) {
    steps.push({ mark: "fail", text: "MCP: fant ikke `claude` på PATH. Kjør selv:", lines: [commands.mcpRemove] });
  } else if (dryRun) {
    steps.push({ mark: "change", text: "MCP: fjernes. Kjører:", lines: [commands.mcpRemove] });
  } else {
    const removed = await runClaude(env.claudeBin, commands.mcpRemoveArgs);
    steps.push(
      removed.ok
        ? { mark: "ok", changed: true, text: "MCP: fjernet (user scope)" }
        : { mark: "fail", text: "MCP: `claude mcp remove` feilet", lines: [...firstLines(removed.output), `Kjør selv: ${commands.mcpRemove}`] },
    );
  }

  // 2. Hook: only Pek's commands for this cli.js.
  const where = short(file.path);
  const others = hook.others.map((cli) => `Lar stå: Pek-hook for en annen cli.js (${cli})`);
  if (hook.next === null) {
    steps.push({ mark: "ok", text: `Hook: ingen Pek-hook for denne cli.js i ${where}`, lines: others.length ? others : undefined });
  } else if (dryRun) {
    steps.push({ mark: "change", text: `Hook: fjernes fra ${where}`, lines: others.length ? others : undefined });
  } else {
    try {
      const backup = await writeSettings(file, hook.next, now(env));
      steps.push({ mark: "ok", changed: true, text: `Hook: fjernet fra ${where}`, lines: [...(backup ? [`Backup: ${short(backup)}`] : []), ...others] });
    } catch (error) {
      steps.push({ mark: "fail", text: `Hook: ${message(error)}` });
    }
  }

  // 3. Skills: only ours (the marker), never a skill of the user's own with the same name.
  for (const skill of SKILLS) {
    const state = await skillState(env.claudeDir, skill);
    if (state === "missing") continue;
    const where = short(join(env.claudeDir, "skills", skill.name));
    if (state === "foreign") steps.push({ mark: "ok", text: `Skill ${skill.name}: ${where} er ikke Pek sin, så den står` });
    else if (dryRun) steps.push({ mark: "change", text: `Skill ${skill.name}: fjernes fra ${where}` });
    else {
      try {
        await removeSkill(env.claudeDir, skill);
        steps.push({ mark: "ok", changed: true, text: `Skill ${skill.name}: fjernet fra ${where}` });
      } catch (error) {
        steps.push({ mark: "fail", text: `Skill ${skill.name}: ${message(error)}` });
      }
    }
  }

  // 4. The token and ~/.pek stay: pins and the extension's token survive a reinstall.
  steps.push({ mark: "ok", text: `Token og ${short(env.pekHome)} står igjen (slett mappen selv om du vil)` });

  return summarize(steps, dryRun, "uninstall");
}

export async function runInstall(command: Command, args: string[]): Promise<void> {
  const unknown = args.filter((a) => a !== "--dry-run" && a !== "-n");
  if (unknown.length) {
    process.stderr.write(`Ukjent valg: ${unknown.join(" ")}\nBruk: pek ${command} [--dry-run]\n`);
    process.exitCode = 1;
    return;
  }
  const outcome = await (command === "install" ? install : uninstall)(defaultInstallEnv(), { dryRun: args.length > 0 });
  process.stdout.write(formatOutcome(outcome));
  process.exitCode = outcome.ok ? 0 : 1;
}
