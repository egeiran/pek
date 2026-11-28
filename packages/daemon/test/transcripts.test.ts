// «Send til økt» (plan §7.6): telling sessions apart by their title and last prompt, read from the
// end of Claude Code's transcript. Hermetic: a temp folder stands in for ~/.claude.
import { appendFileSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SessionDirectory } from "../src/sessions.js";
import { labelText, projectFolder, scanTail, TranscriptLabels } from "../src/transcripts.js";
import { cleanupAll, tempDir, tempRepo } from "./helpers.js";

afterEach(cleanupAll);

const A = "aaaaaaaa-1111-4111-8111-111111111111";
const B = "bbbbbbbb-2222-4222-8222-222222222222";

const line = (entry: Record<string, unknown>) => `${JSON.stringify(entry)}\n`;
const aiTitle = (title: string, sessionId = A) => line({ type: "ai-title", aiTitle: title, sessionId });
const customTitle = (title: string, sessionId = A) => line({ type: "custom-title", customTitle: title, sessionId });
const lastPrompt = (prompt: string, sessionId = A) => line({ type: "last-prompt", lastPrompt: prompt, leafUuid: "x", sessionId });
const user = (text: string) => line({ type: "user", message: { role: "user", content: text }, sessionId: A });

function transcript(home: string, cwd: string, sessionId: string, content: string): string {
  const dir = join(home, "projects", projectFolder(cwd));
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${sessionId}.jsonl`);
  writeFileSync(file, content);
  return file;
}

describe("transcript labels", () => {
  it("uses Claude Code's folder naming: every non-alphanumeric character becomes «-»", () => {
    expect(projectFolder("/Users/x/dev/Min-App")).toBe("-Users-x-dev-Min-App");
    expect(projectFolder("/Users/x/pek/.worktrees/m2b")).toBe("-Users-x-pek--worktrees-m2b");
  });

  it("takes the newest title and prompt; a /rename title beats Claude's own", async () => {
    const home = tempDir("pek-claude-");
    const file = transcript(home, "/r", A, aiTitle("Gammel tittel") + lastPrompt("første") + user("hei") + aiTitle("Lua-farge") + lastPrompt("hvilken farge har lua"));
    const labels = new TranscriptLabels(home);
    expect(await labels.read(A, "/r")).toMatchObject({ title: "Lua-farge", lastPrompt: "hvilken farge har lua" });
    appendFileSync(file, customTitle("Pek #7") + aiTitle("Noe annet"));
    expect(await labels.read(A, "/r")).toMatchObject({ title: "Pek #7", lastPrompt: "hvilken farge har lua" });
  });

  it("makes page-bound text harmless: one line, no control or bidi characters, capped", () => {
    const bidi = String.fromCodePoint(0x202e);
    const zeroWidth = String.fromCodePoint(0x200b);
    expect(labelText(`linje 1\nlinje\t2${bidi}${zeroWidth}`, 80)).toBe("linje 1 linje 2");
    expect(labelText("x".repeat(200), 80)).toHaveLength(80);
    expect(labelText(42, 80)).toBeUndefined();
    expect(labelText(" \n ", 80)).toBeUndefined();
  });

  it("ignores other sessions' entries, garbage lines and text that only looks like an entry", () => {
    const fake = JSON.stringify({ type: "user", message: `{"type":"ai-title","aiTitle":"injisert"}` });
    const nested = line({ type: "user", toolResult: { type: "ai-title", aiTitle: "nøstet" } });
    const text = [aiTitle("ekte"), "ikke json {\"type\":\"ai-title\"\n", fake, "\n", nested, aiTitle("annen økt", B), "[1,2]"].join("");
    expect(scanTail(text, A, false)).toEqual({ aiTitle: "ekte" });
  });

  it("reads only the end of a big transcript, and skips a cut-off first line", async () => {
    const home = tempDir("pek-claude-");
    const filler = user("x".repeat(4000)).repeat(1000); // ~4 MB of conversation
    transcript(home, "/r", A, aiTitle("helt i starten") + filler + aiTitle("nær slutten") + lastPrompt("siste"));
    expect(await new TranscriptLabels(home).read(A, "/r")).toMatchObject({ title: "nær slutten", lastPrompt: "siste" });
    // Nothing in the last 2 MB: no title rather than reading the whole file.
    const old = tempDir("pek-claude-");
    transcript(old, "/r", A, aiTitle("helt i starten") + filler);
    expect(await new TranscriptLabels(old).read(A, "/r")).toEqual({ lastActiveAt: expect.any(Number) });
    // A cut-off first line is not parsed, even if its tail looks like an entry.
    expect(scanTail(`ype":"ai-title","aiTitle":"halv"}\n${aiTitle("hel")}`, A, true)).toEqual({ aiTitle: "hel" });
  });

  it("finds a transcript in another project folder (long paths, hook-only sessions), not through symlinks", async () => {
    const home = tempDir("pek-claude-");
    transcript(home, "/some/other/folder", A, aiTitle("funnet likevel"));
    let now = 0;
    const labels = new TranscriptLabels(home, () => now);
    expect(await labels.read(A, "/r")).toMatchObject({ title: "funnet likevel" });
    expect(await labels.read(B, "/r")).toEqual({});
    transcript(home, "/r", B, aiTitle("ny", B));
    now += 1000;
    expect(await labels.read(B, "/r")).toMatchObject({ title: "ny" }); // the direct folder is always checked
    const linked = "cccccccc-3333-4333-8333-333333333333";
    const target = join(tempDir(), "elsewhere.jsonl");
    writeFileSync(target, aiTitle("via lenke", linked));
    mkdirSync(join(home, "projects", projectFolder("/l")), { recursive: true });
    symlinkSync(target, join(home, "projects", projectFolder("/l"), `${linked}.jsonl`));
    expect(await labels.read(linked, "/l")).toEqual({});
    expect(await labels.read("../../etc/passwd", "/r")).toEqual({});
  });

  it("gives SessionDirectory titles and activity, and a failing reader never breaks the list", async () => {
    const repo = tempRepo();
    const home = tempDir("pek-claude-");
    transcript(home, repo, A, aiTitle("MCP-server for butikken") + lastPrompt("Jeg vil lage en MCP-server"));
    const agents = async () =>
      JSON.stringify([
        { sessionId: A, cwd: repo, kind: "interactive", name: "butikk-e5", status: "waiting", startedAt: 1 },
        { sessionId: B, cwd: repo, kind: "interactive", name: "butikk-40", status: "idle", startedAt: 2 },
      ]);
    const list = await new SessionDirectory(agents, () => 10, new TranscriptLabels(home).read).list(repo);
    // A's transcript changed just now, B has none: A is the most recently active.
    expect(list.map((s) => s.sessionId)).toEqual([A, B]);
    expect(list[0]).toMatchObject({ name: "butikk-e5", title: "MCP-server for butikken", lastPrompt: "Jeg vil lage en MCP-server", status: "waiting" });
    expect(list[0]?.lastActiveAt).toBeGreaterThan(1000);
    expect(list[1]).not.toHaveProperty("title");
    // A busy session's transcript changes all the time: the idle one the user just typed in stays first.
    const busy = async () =>
      JSON.stringify([
        { sessionId: A, cwd: repo, kind: "interactive", name: "jobber", status: "busy", startedAt: 1 },
        { sessionId: B, cwd: repo, kind: "interactive", name: "ledig", status: "idle", startedAt: 2 },
      ]);
    const focus = new SessionDirectory(busy, () => 500, new TranscriptLabels(home).read);
    focus.touch(B, repo);
    expect((await focus.list(repo)).map((s) => s.name)).toEqual(["ledig", "jobber"]);
    const failing = new SessionDirectory(agents, () => 10, async () => {
      throw new Error("boom");
    });
    expect((await failing.list(repo)).map((s) => s.name)).toEqual(["butikk-40", "butikk-e5"]);
  });
});
