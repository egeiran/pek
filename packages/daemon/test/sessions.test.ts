// «Send til økt» (plan §7.6): which sessions exist, sending a pin to one, and starting a new one.
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Pin, SessionInfo } from "@pek/shared";
import { afterEach, describe, expect, it } from "vitest";
import { commandFileContent, launchInTerminal, launchPrompt, shellQuote } from "../src/launch.js";
import { mainCheckoutOf, repoFamily } from "../src/repo-root.js";
import type { Launcher } from "../src/server.js";
import { DaemonClient } from "../src/client.js";
import { hookOutput } from "../src/hook.js";
import { findClaudeBin, SessionDirectory } from "../src/sessions.js";
import { cleanupAll, fakeResolver, ORIGIN, pinCreate, startDaemon, tempDir, tempRepo, type TestDaemon } from "./helpers.js";

afterEach(cleanupAll);

const A = "aaaaaaaa-1111-4111-8111-111111111111";
const B = "bbbbbbbb-2222-4222-8222-222222222222";
const C = "cccccccc-3333-4333-8333-333333333333";

function addWorktree(repo: string): string {
  execFileSync("git", ["-C", repo, "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "init"]);
  const worktree = join(tempDir("pek-wt-parent-"), "wt");
  execFileSync("git", ["-C", repo, "worktree", "add", "-q", worktree]);
  return worktree;
}

describe("repoFamily", () => {
  it("is the repo itself for a normal checkout, also from a subfolder", () => {
    const repo = tempRepo();
    mkdirSync(join(repo, "app"));
    expect(repoFamily(join(repo, "app"))).toEqual([repo]);
    expect(mainCheckoutOf(repo)).toBeNull();
  });

  it("ignores a crafted .git file that points into another repo", () => {
    const victim = tempRepo();
    const evil = tempDir("pek-evil-");
    mkdirSync(join(evil, "x"));
    writeFileSync(join(evil, ".git"), "gitdir: x\n");
    writeFileSync(join(evil, "x", "commondir"), `${join(victim, ".git")}\n`);
    expect(repoFamily(evil)).toEqual([evil]);
  });

  it("adds the main checkout for a linked worktree, using only file reads", () => {
    const repo = tempRepo();
    const worktree = addWorktree(repo);
    expect(repoFamily(worktree)).toEqual([worktree, repo]);
    expect(repoFamily(tempDir())).toEqual([]);
  });
});

describe("findClaudeBin", () => {
  it("only takes an executable file from an absolute PATH entry", () => {
    const relative = "node_modules/.bin";
    const dirAsClaude = tempDir("pek-bin-");
    mkdirSync(join(dirAsClaude, "claude"));
    const good = tempDir("pek-bin-");
    writeFileSync(join(good, "claude"), "#!/bin/sh\n");
    chmodSync(join(good, "claude"), 0o755);
    expect(findClaudeBin({ PATH: [relative, dirAsClaude, good].join(":") })).toBe(join(good, "claude"));
    expect(findClaudeBin({ PATH: relative })).toBeNull();
  });
});

describe("SessionDirectory", () => {
  it("lists sessions in the repo (also subfolders and worktrees) plus ones only the hook has seen, best first", async () => {
    const repo = tempRepo();
    const worktree = addWorktree(repo);
    const other = tempRepo();
    let now = 1_000_000;
    const agents = [
      { sessionId: A, cwd: repo, kind: "interactive", name: "repo-a", status: "busy", startedAt: 100 },
      { sessionId: B, cwd: worktree, kind: "background", name: "wt-b", status: "idle", startedAt: 200 },
      { sessionId: C, cwd: other, kind: "interactive", name: "other" },
      { sessionId: "not-a-uuid", cwd: repo },
      "garbage",
    ];
    const sessions = new SessionDirectory(async () => JSON.stringify(agents), () => now);
    const vscode = "dddddddd-4444-4444-8444-444444444444";
    sessions.touch(vscode, repo);
    now += 10;
    sessions.touch(A, repo); // most recent prompt wins

    const list = await sessions.list(repo);
    // Hook-only (VS Code, or ended) last while `claude agents` works.
    expect(list.map((s) => s.sessionId)).toEqual([A, B, vscode]);
    expect(list[0]).toMatchObject({ name: "repo-a", kind: "interactive", status: "busy", lastPromptAt: now });
    expect(list[1]).toMatchObject({ kind: "background", cwd: worktree });
    expect(list[2]).toMatchObject({ kind: "unknown" });
  });

  it("never suggests a hook-only (maybe ended) session ahead of a live one, and skips nested repos", async () => {
    const repo = tempRepo();
    const nested = join(repo, "vendor", "lib");
    mkdirSync(nested, { recursive: true });
    execFileSync("git", ["init", "-q", nested]);
    let calls = 0;
    const sessions = new SessionDirectory(async () => {
      calls++;
      return JSON.stringify([
        { sessionId: A, cwd: repo, kind: "interactive", startedAt: 1 },
        { sessionId: C, cwd: nested, kind: "interactive", startedAt: 5 },
      ]);
    }, () => 1000);
    sessions.touch(B, repo); // newer activity, but `claude agents` does not list it
    const [first, second] = await Promise.all([sessions.list(repo), sessions.list(repo)]);
    expect(first.map((s) => s.sessionId)).toEqual([A, B]);
    expect(second).toEqual(first);
    expect(calls).toBe(1); // one shared `claude agents` run
  });

  it("falls back to hook-seen sessions when `claude agents` fails, and forgets stale ones", async () => {
    const repo = tempRepo();
    let now = 0;
    const sessions = new SessionDirectory(async () => {
      throw new Error("no claude");
    }, () => now);
    sessions.touch(A, repo);
    expect((await sessions.list(repo)).map((s) => s.sessionId)).toEqual([A]);
    now += 3 * 60 * 60 * 1000;
    expect(await sessions.list(repo)).toEqual([]);
  });
});

describe("launching a new session in Terminal", () => {
  it("builds the prompt from numbers and ids only, and quotes everything for zsh", () => {
    expect(launchPrompt([{ number: 3, id: "abc" }])).toContain("Pek-pinen #3 (id: abc)");
    expect(shellQuote("it's")).toBe(`'it'\\''s'`);
    const file = commandFileContent({
      repo: "/Users/x/my 'repo'",
      claudeBin: "/usr/local/bin/claude",
      sessionId: A,
      name: "Pek #3",
      permissionMode: "auto",
      prompt: "Fiks #3; rm -rf ~",
    });
    expect(file.split("\n")[0]).toBe("#!/bin/zsh -l");
    // claude is not exec'd: when it ends, the window becomes a normal login shell in the repo.
    expect(file).not.toMatch(/^exec .*claude/m);
    expect(file.trimEnd().split("\n").at(-1)).toBe('exec "${SHELL:-/bin/zsh}" -l');
    expect(file).toContain(`cd '/Users/x/my '\\''repo'\\''' || exit 1`);
    expect(file).toContain(`--session-id '${A}' -n 'Pek #3' --permission-mode 'auto' 'Fiks #3; rm -rf ~'`);
  });

  it("writes an owner-only .command file under ~/.pek/launch and opens it", async () => {
    const home = tempDir();
    const opened: string[] = [];
    const file = await launchInTerminal(home, async (f) => void opened.push(f), {
      repo: "/r",
      claudeBin: "claude",
      sessionId: A,
      name: "Pek #1",
      permissionMode: "acceptEdits",
      prompt: "p",
    });
    expect(opened).toEqual([file]);
    expect(file).toBe(join(home, "launch", `${A}.command`));
    expect(statSync(file).mode & 0o777).toBe(0o700);
    expect(readFileSync(file, "utf8")).toContain("--permission-mode 'acceptEdits'");
  });
});

describe("HTTP: /sessions, /pins/:id/send and session-aware /deliver", () => {
  async function setup(options: { launcher?: Launcher; agents?: (repo: string) => unknown[] } = {}) {
    const repo = tempRepo();
    const sessions = new SessionDirectory(async () => JSON.stringify(options.agents?.(repo) ?? []));
    const daemon = await startDaemon({ resolver: fakeResolver({ [ORIGIN]: repo }), sessions, launcher: options.launcher });
    return { repo, daemon };
  }
  const post = (daemon: TestDaemon, path: string, body: unknown) =>
    fetch(`${daemon.url}${path}`, { method: "POST", headers: daemon.headers(), body: JSON.stringify(body) });
  const createPin = async (daemon: TestDaemon, comment = "gjør den mindre") =>
    (await (await post(daemon, "/pins", pinCreate({ comment }))).json()) as Pin;
  const deliver = async (daemon: TestDaemon, repo: string, sessionId?: string) =>
    (await (await post(daemon, "/deliver", { repo, ...(sessionId ? { sessionId } : {}) })).json()) as {
      pins: Pin[];
      waiting: { id: string; number: number }[];
    };

  it("lists the repo's sessions", async () => {
    const { repo, daemon } = await setup({ agents: (r) => [{ sessionId: A, cwd: r, kind: "interactive", name: "a" }] });
    const res = await fetch(`${daemon.url}/sessions?repo=${encodeURIComponent(repo)}`, { headers: daemon.headers() });
    expect(((await res.json()) as SessionInfo[]).map((s) => s.name)).toEqual(["a"]);
  });

  it("mentions queued pins once per session, never marks them, and only delivers sent pins to their session", async () => {
    const { repo, daemon } = await setup();
    const queued = await createPin(daemon, "i køen");
    const sent = await createPin(daemon, "sendt til A");
    const res = await post(daemon, `/pins/${sent.id}/send`, { to: "session", sessionId: A });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { pin: Pin }).pin).toMatchObject({ deliverTo: A, delivered: false, sendNow: true });

    const inA = await deliver(daemon, repo, A);
    expect(inA.pins.map((p) => p.id)).toEqual([sent.id]);
    expect(inA.pins[0]).toMatchObject({ delivered: true, deliveredTo: A });
    expect(inA.waiting).toEqual([{ id: queued.id, number: queued.number }]);
    expect(await deliver(daemon, repo, A)).toEqual({ pins: [], waiting: [] });

    const inB = await deliver(daemon, repo, B);
    expect(inB.pins).toEqual([]);
    expect(inB.waiting.map((w) => w.id)).toEqual([queued.id]); // B is told too; nobody ate it
    // An old hook without a session id still gets the queued pin, but never one sent elsewhere.
    expect((await deliver(daemon, repo)).pins.map((p) => p.id)).toEqual([queued.id]);
  });

  it("does not call a pin «waiting» once an agent has it in progress", async () => {
    const { repo, daemon } = await setup();
    const pin = await createPin(daemon);
    await fetch(`${daemon.url}/pins/${pin.id}`, { method: "PATCH", headers: daemon.headers(), body: JSON.stringify({ status: "in_progress" }) });
    expect((await deliver(daemon, repo, A)).waiting).toEqual([]);
  });

  it("sending again (to another session) re-targets a pin that was already delivered", async () => {
    const { repo, daemon } = await setup();
    const pin = await createPin(daemon);
    await post(daemon, `/pins/${pin.id}/send`, { to: "session", sessionId: A });
    await deliver(daemon, repo, A);
    await post(daemon, `/pins/${pin.id}/send`, { to: "session", sessionId: B });
    expect((await deliver(daemon, repo, B)).pins.map((p) => p.id)).toEqual([pin.id]);
  });

  it("starts a new Terminal session targeted at the pin, with the chosen permission mode", async () => {
    const calls: Parameters<Launcher["terminal"]>[0][] = [];
    const { repo, daemon } = await setup({ launcher: { terminal: async (o) => void calls.push(o) } });
    const pin = await createPin(daemon);
    const res = await post(daemon, `/pins/${pin.id}/send`, { to: "terminal", permissionMode: "acceptEdits" });
    const body = (await res.json()) as { pin: Pin; delivery: { kind: string; sessionId: string } };
    expect(body.delivery.kind).toBe("terminal");
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ repo, sessionId: body.delivery.sessionId, permissionMode: "acceptEdits" });
    expect(body.pin.deliverTo).toBe(body.delivery.sessionId);
    expect((await deliver(daemon, repo, body.delivery.sessionId)).pins.map((p) => p.id)).toEqual([pin.id]);
  });

  it("defaults to auto, refuses modes that skip permissions, and needs claude", async () => {
    const calls: string[] = [];
    const { daemon } = await setup({ launcher: { terminal: async (o) => void calls.push(o.permissionMode) } });
    const pin = await createPin(daemon);
    await post(daemon, `/pins/${pin.id}/send`, { to: "terminal" });
    expect(calls).toEqual(["auto"]);
    for (const mode of ["bypassPermissions", "dontAsk"]) {
      expect((await post(daemon, `/pins/${pin.id}/send`, { to: "terminal", permissionMode: mode })).status).toBe(400);
    }
    expect((await post(daemon, `/pins/${pin.id}/send`, { to: "session", sessionId: "not-a-uuid" })).status).toBe(400);
    expect((await post(daemon, `/pins/${pin.id}/send`, { to: "terminal", prompt: "do evil" })).status).toBe(200); // extra keys stripped

    const { daemon: noClaude } = await setup();
    const other = await createPin(noClaude);
    const res = await post(noClaude, `/pins/${other.id}/send`, { to: "terminal" });
    expect(res.status).toBe(503);
  });

  it("puts the pin back in the queue when Terminal cannot be opened", async () => {
    const { repo, daemon } = await setup({
      launcher: {
        terminal: async () => {
          throw new Error("no Terminal");
        },
      },
    });
    const pin = await createPin(daemon);
    expect((await post(daemon, `/pins/${pin.id}/send`, { to: "terminal" })).status).toBe(500);
    const after = (await (await fetch(`${daemon.url}/pins/${pin.id}`, { headers: daemon.headers() })).json()) as Pin;
    expect(after.deliverTo).toBeUndefined();
    expect((await deliver(daemon, repo, A)).waiting.map((w) => w.id)).toEqual([pin.id]);
  });

  it("a failed launch restores the earlier send, and never undoes a send made in the meantime", async () => {
    let onLaunch: () => Promise<void> = async () => {};
    const { repo, daemon } = await setup({
      launcher: {
        terminal: async () => {
          await onLaunch();
          throw new Error("no Terminal");
        },
      },
    });
    const pin = await createPin(daemon);
    await post(daemon, `/pins/${pin.id}/send`, { to: "session", sessionId: A });
    await post(daemon, `/pins/${pin.id}/send`, { to: "terminal" });
    expect((await deliver(daemon, repo, A)).pins.map((p) => p.id)).toEqual([pin.id]);

    onLaunch = async () => void (await post(daemon, `/pins/${pin.id}/send`, { to: "session", sessionId: B }));
    expect((await post(daemon, `/pins/${pin.id}/send`, { to: "terminal" })).status).toBe(500);
    expect((await deliver(daemon, repo, B)).pins.map((p) => p.id)).toEqual([pin.id]);
  });

  it("only sends active pins", async () => {
    const { daemon } = await setup({ launcher: { terminal: async () => {} } });
    const pin = await createPin(daemon);
    await fetch(`${daemon.url}/pins/${pin.id}`, { method: "PATCH", headers: daemon.headers(), body: JSON.stringify({ status: "fixed" }) });
    expect((await post(daemon, `/pins/${pin.id}/send`, { to: "terminal" })).status).toBe(409);
  });

  it("answers 404 for sending an unknown pin", async () => {
    const { daemon } = await setup();
    expect((await post(daemon, "/pins/nope/send", { to: "session", sessionId: A })).status).toBe(404);
  });
});

describe("HTTP: POST /pins/send, several pins to one session (#31)", () => {
  const post = (daemon: TestDaemon, path: string, body: unknown) =>
    fetch(`${daemon.url}${path}`, { method: "POST", headers: daemon.headers(), body: JSON.stringify(body) });
  const createPin = async (daemon: TestDaemon, comment: string, origin = ORIGIN) =>
    (await (await post(daemon, "/pins", pinCreate({ comment, page: { url: `${origin}/`, origin, route: "/", viewport: { width: 1280, height: 800, dpr: 2 } } }))).json()) as Pin;
  const get = async (daemon: TestDaemon, id: string) => (await (await fetch(`${daemon.url}/pins/${id}`, { headers: daemon.headers() })).json()) as Pin;
  const deliver = async (daemon: TestDaemon, repo: string, sessionId: string) =>
    ((await (await post(daemon, "/deliver", { repo, sessionId })).json()) as { pins: Pin[] }).pins.map((pin) => pin.id).sort();

  it("opens one Terminal session for all of them, with every number in the prompt", async () => {
    const calls: Parameters<Launcher["terminal"]>[0][] = [];
    const repo = tempRepo();
    const daemon = await startDaemon({ resolver: fakeResolver({ [ORIGIN]: repo }), launcher: { terminal: async (o) => void calls.push(o) } });
    const pins = [await createPin(daemon, "en"), await createPin(daemon, "to"), await createPin(daemon, "tre")];
    const res = await post(daemon, "/pins/send", { ids: pins.map((pin) => pin.id), send: { to: "terminal", permissionMode: "acceptEdits" } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { pins: Pin[]; delivery: { kind: string; sessionId: string } };
    expect(calls).toHaveLength(1); // one session, not three
    expect(calls[0]).toMatchObject({ repo, sessionId: body.delivery.sessionId, permissionMode: "acceptEdits" });
    expect(calls[0]!.pins.map((pin) => pin.number)).toEqual([1, 2, 3]);
    expect(body.pins.every((pin) => pin.deliverTo === body.delivery.sessionId && pin.sendNow)).toBe(true);
    expect(await deliver(daemon, repo, body.delivery.sessionId)).toEqual(pins.map((pin) => pin.id).sort());
  });

  it("sends them all to an existing session", async () => {
    const repo = tempRepo();
    const daemon = await startDaemon({ resolver: fakeResolver({ [ORIGIN]: repo }) });
    const a = await createPin(daemon, "en");
    const b = await createPin(daemon, "to");
    const res = await post(daemon, "/pins/send", { ids: [a.id, b.id, a.id], send: { to: "session", sessionId: A } });
    expect(((await res.json()) as { pins: Pin[] }).pins).toHaveLength(2); // the same id twice is one pin
    expect(await deliver(daemon, repo, A)).toEqual([a.id, b.id].sort());
  });

  it("sends none when one is done, unknown, or in another repo, and nothing is left half sent", async () => {
    const calls: unknown[] = [];
    const repo = tempRepo();
    const other = tempRepo();
    const OTHER = "http://localhost:4000";
    const daemon = await startDaemon({ resolver: fakeResolver({ [ORIGIN]: repo, [OTHER]: other }), launcher: { terminal: async (o) => void calls.push(o) } });
    const a = await createPin(daemon, "aktiv");
    const done = await createPin(daemon, "ferdig");
    await fetch(`${daemon.url}/pins/${done.id}`, { method: "PATCH", headers: daemon.headers(), body: JSON.stringify({ status: "fixed" }) });
    const elsewhere = await createPin(daemon, "i et annet repo", OTHER);

    const notActive = await post(daemon, "/pins/send", { ids: [a.id, done.id], send: { to: "terminal" } });
    expect(notActive.status).toBe(409);
    expect(await notActive.json()).toMatchObject({ error: "not_active" });
    expect((await post(daemon, "/pins/send", { ids: [a.id, "nope"], send: { to: "terminal" } })).status).toBe(404);
    const mixed = await post(daemon, "/pins/send", { ids: [a.id, elsewhere.id], send: { to: "session", sessionId: A } });
    expect(mixed.status).toBe(400);
    expect(await mixed.json()).toMatchObject({ error: "mixed_repos" });
    expect((await post(daemon, "/pins/send", { ids: [], send: { to: "terminal" } })).status).toBe(400);
    expect(calls).toHaveLength(0);
    expect((await get(daemon, a.id)).deliverTo).toBeUndefined();
  });

  it("puts every pin back as it was when Terminal cannot be opened", async () => {
    const repo = tempRepo();
    const daemon = await startDaemon({
      resolver: fakeResolver({ [ORIGIN]: repo }),
      launcher: {
        terminal: async () => {
          throw new Error("no Terminal");
        },
      },
    });
    const queued = await createPin(daemon, "i køen");
    const sentBefore = await createPin(daemon, "sendt til A før");
    await post(daemon, `/pins/${sentBefore.id}/send`, { to: "session", sessionId: A });
    expect((await post(daemon, "/pins/send", { ids: [queued.id, sentBefore.id], send: { to: "terminal" } })).status).toBe(500);
    expect((await get(daemon, queued.id)).deliverTo).toBeUndefined();
    expect((await get(daemon, sentBefore.id)).deliverTo).toBe(A);
  });

  it("puts back the ones marked before a pin that could not be", async () => {
    const repo = tempRepo();
    const daemon = await startDaemon({ resolver: fakeResolver({ [ORIGIN]: repo }) });
    const first = await createPin(daemon, "sendt til A før");
    const second = await createPin(daemon, "feiler");
    await post(daemon, `/pins/${first.id}/send`, { to: "session", sessionId: A });
    const sendTo = daemon.store.sendTo.bind(daemon.store);
    daemon.store.sendTo = async (id, sessionId) => {
      if (id === second.id) throw new Error("disk full");
      return sendTo(id, sessionId);
    };
    const B = "bbbbbbbb-2222-4222-8222-222222222222";
    expect((await post(daemon, "/pins/send", { ids: [first.id, second.id], send: { to: "session", sessionId: B } })).status).toBe(500);
    expect((await get(daemon, first.id)).deliverTo).toBe(A);
    expect(await deliver(daemon, repo, B)).toEqual([]);
  });

  it("takes 20 at a time, the same id counted once, and refuses more", async () => {
    const repo = tempRepo();
    const daemon = await startDaemon({ resolver: fakeResolver({ [ORIGIN]: repo }) });
    const ids: string[] = [];
    for (let i = 0; i < 21; i++) ids.push((await createPin(daemon, `pin ${i}`)).id);
    expect((await post(daemon, "/pins/send", { ids, send: { to: "session", sessionId: A } })).status).toBe(400);
    const twenty = ids.slice(0, 20);
    const res = await post(daemon, "/pins/send", { ids: [...twenty, ...twenty], send: { to: "session", sessionId: A } });
    expect(res.status).toBe(200);
    expect(await deliver(daemon, repo, A)).toEqual([...twenty].sort());
  });

  it("needs claude for a new session", async () => {
    const repo = tempRepo();
    const daemon = await startDaemon({ resolver: fakeResolver({ [ORIGIN]: repo }) });
    const pin = await createPin(daemon, "en");
    expect((await post(daemon, "/pins/send", { ids: [pin.id], send: { to: "terminal" } })).status).toBe(503);
  });
});

describe("hookOutput", () => {
  it("keeps what one repo delivered when the other call fails (worktree family)", async () => {
    const repo = tempRepo();
    const worktree = addWorktree(repo);
    const sent = { ...pinCreate(), id: "p1", number: 1, repo, status: "open", deliverTo: A } as unknown as Pin;
    const client = {
      deliver: async (r: string) => {
        if (r === worktree) throw new Error("400 bad_repo");
        return { pins: [sent], waiting: [] };
      },
    } as unknown as DaemonClient;
    const out = await hookOutput(JSON.stringify({ cwd: worktree, session_id: A }), client);
    expect(out).toContain("Brukeren sendte 1 pin til denne økten");
    expect(out).toContain("Brukeren valgte denne økten for dem.");
  });
});
