// #40 E: a pin left «jobber» by a session that has ended is found again (list_pins by default, the hook's queue line),
// marked, while a pin a running session holds stays out, so two sessions don't take the same pin.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { Pin } from "@pek/shared";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { ABANDONED_AFTER_MS, ABANDONED_NOTE, holders, isAbandoned } from "../src/abandoned.js";
import { DaemonClient } from "../src/client.js";
import { hookOutput } from "../src/hook.js";
import { SessionDirectory } from "../src/sessions.js";
import { cleanupAll, fakeResolver, ORIGIN, pinCreate, startDaemon, tempRepo, type TestDaemon } from "./helpers.js";

const CLI = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const clients: Client[] = [];

afterEach(async () => {
  while (clients.length) await clients.pop()?.close();
  await cleanupAll();
});

const A = "aaaaaaaa-1111-4111-8111-111111111111";
const B = "bbbbbbbb-2222-4222-8222-222222222222";
const C = "cccccccc-3333-4333-8333-333333333333";
const HOUR = 60 * 60 * 1000;

const pinWith = (fields: Partial<Pin>): Pin =>
  Pin.parse({
    schemaVersion: 1,
    id: "p1",
    number: 1,
    repo: "/r",
    comment: "x",
    status: "in_progress",
    delivered: true,
    target: pinCreate().target,
    page: pinCreate().page,
    lazy: {},
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date().toISOString(),
    ...fields,
  });

describe("isAbandoned", () => {
  it("is an in_progress pin whose sessions all have ended, or one without a session untouched for 30 minutes", () => {
    const now = Date.now();
    const held = pinWith({ deliverTo: A, deliveredTo: A });
    expect(holders(held)).toEqual([A]);
    expect(isAbandoned(held, new Set([A]), now)).toBe(false);
    expect(isAbandoned(held, new Set([B]), now)).toBe(true);
    expect(isAbandoned(pinWith({ deliverTo: B, deliveredTo: A }), new Set([B]), now)).toBe(false); // sent on to B, which runs
    // Not known which sessions run: a pin with a session is never called left.
    expect(isAbandoned(held, null, now)).toBe(false);
    const quiet = (ms: number) => pinWith({ updatedAt: new Date(now - ms).toISOString() });
    expect(isAbandoned(quiet(ABANDONED_AFTER_MS + 1000), null, now)).toBe(true);
    expect(isAbandoned(quiet(ABANDONED_AFTER_MS - 1000), new Set(), now)).toBe(false);
    for (const status of ["open", "needs_input", "fixed"] as const) expect(isAbandoned(pinWith({ status, deliverTo: A }), new Set(), now)).toBe(false);
  });
});

describe("SessionDirectory: which sessions run", () => {
  const agentsIn = (repo: string, ids: string[]) => async () => JSON.stringify(ids.map((sessionId) => ({ sessionId, cwd: repo, kind: "interactive" })));

  it("running() is what list() gives, and null when `claude agents` does not answer", async () => {
    const repo = tempRepo();
    const sessions = new SessionDirectory(agentsIn(repo, [A]));
    sessions.touch(B, repo);
    expect(await sessions.running(repo)).toEqual(new Set([A, B]));
    expect(new Set((await sessions.list(repo)).map((s) => s.sessionId))).toEqual(new Set([A, B]));
    const broken = new SessionDirectory(async () => Promise.reject(new Error("no claude")));
    broken.touch(B, repo);
    expect(await broken.running(repo)).toBeNull();
    expect(await broken.anyRunning(repo, [B])).toBe(true); // the hook has seen it
    expect(await broken.anyRunning(repo, [A])).toBeNull();
  });

  it("runningNow() never waits: null before `claude agents` has answered, then its last answer, however old", async () => {
    const repo = tempRepo();
    let clock = Date.now();
    let answer: (json: string) => void = () => {};
    let runs = 0;
    const sessions = new SessionDirectory(
      () =>
        new Promise<string>((resolve) => {
          runs++;
          answer = resolve;
        }),
      () => clock,
    );
    expect(sessions.runningNow(repo)).toBeNull();
    expect(sessions.runningNow(repo)).toBeNull();
    expect(runs).toBe(1); // one run in the background, shared
    answer(JSON.stringify([{ sessionId: A, cwd: repo }]));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(sessions.runningNow(repo)).toEqual(new Set([A]));
    clock += HOUR; // stale: a new run starts, the old answer is used meanwhile
    expect(sessions.runningNow(repo)).toEqual(new Set([A]));
    expect(runs).toBe(2);
  });
});

/** A daemon whose `claude agents` lists `running` in the repo, with a clock the test moves. */
async function setup(options: { running?: string[]; agents?: () => Promise<string> } = {}) {
  const repo = tempRepo();
  const clock = { now: Date.now() };
  const sessions = new SessionDirectory(
    options.agents ?? (async () => JSON.stringify((options.running ?? []).map((sessionId) => ({ sessionId, cwd: repo, kind: "interactive" })))),
    () => clock.now,
  );
  const daemon = await startDaemon({ resolver: fakeResolver({ [ORIGIN]: repo }), sessions });
  const client = new DaemonClient({ baseUrl: daemon.url, token: daemon.token });
  const post = (path: string, body?: unknown) => fetch(`${daemon.url}${path}`, { method: "POST", headers: daemon.headers(), body: body === undefined ? undefined : JSON.stringify(body) });
  const create = async (comment = "gjør den mindre") => Pin.parse(await (await post("/pins", pinCreate({ comment }))).json());
  const hook = (sessionId: string) => hookOutput(JSON.stringify({ cwd: repo, session_id: sessionId, hook_event_name: "UserPromptSubmit" }), client);
  /** Sent to `session` and delivered there by its hook, then taken (in_progress) by its agent. */
  const begun = async (session: string, comment?: string) => {
    const pin = await create(comment);
    await post(`/pins/${pin.id}/send`, { to: "session", sessionId: session });
    await hook(session);
    return client.updatePin(pin.id, { status: "in_progress", by: "agent" });
  };
  /** The pin file, changed by hand (e.g. how long ago it changed). */
  const rewrite = (pin: Pin, fields: Partial<Pin>) => {
    const file = join(repo, ".pek", "pins", `${pin.id}.json`);
    writeFileSync(file, JSON.stringify({ ...(JSON.parse(readFileSync(file, "utf8")) as Pin), ...fields }));
  };
  return { repo, clock, sessions, daemon, client, create, hook, begun, rewrite };
}

/** The hook saw the session a moment ago; after this it is only `claude agents` that says whether it runs. */
const pastHookMemory = (clock: { now: number }) => (clock.now += 3 * HOUR);

async function connect(cwd: string, daemon: TestDaemon): Promise<Client> {
  const transport = new StdioClientTransport({ command: process.execPath, args: [CLI, "mcp"], cwd, env: { PATH: process.env.PATH ?? "", ...daemon.env() }, stderr: "pipe" });
  const client = new Client({ name: "pek-test", version: "0.0.0" });
  await client.connect(transport);
  clients.push(client);
  return client;
}
const listPins = async (mcp: Client, args: Record<string, unknown> = {}) =>
  ((await mcp.callTool({ name: "list_pins", arguments: args })) as { content: { text?: string }[] }).content[0]?.text ?? "";

describe("list_pins by default (#40 E)", () => {
  it("adds, marked, an in_progress pin whose session has ended; leaves out one a running session holds", async () => {
    const { repo, clock, daemon, begun, create } = await setup({ running: [B] });
    const open = await create("åpen");
    const left = await begun(A, "påbegynt av A");
    const held = await begun(B, "påbegynt av B");
    const mcp = await connect(repo, daemon);
    // A just prompted (the hook saw it): it runs.
    expect(await listPins(mcp)).not.toContain(`#${left.number} `);
    pastHookMemory(clock);
    const lines = (await listPins(mcp)).split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(new RegExp(`^#${open.number} «åpen».*\\[open\\]`));
    expect(lines[1]).toMatch(new RegExp(`^#${left.number} «påbegynt av A».*\\[in_progress\\].* – ${ABANDONED_NOTE}$`));
    expect(lines.join("\n")).not.toContain(`#${held.number} `);
    // Asked for explicitly: as before, every in_progress pin, unmarked.
    const explicit = await listPins(mcp, { status: ["in_progress"] });
    expect(explicit.split("\n")).toHaveLength(2);
    expect(explicit).not.toContain(ABANDONED_NOTE);
  });

  it("takes a pin without a session after 30 quiet minutes, and holds a held one back when `claude agents` does not answer", async () => {
    const { repo, clock, daemon, client, create, begun, rewrite } = await setup({ agents: async () => Promise.reject(new Error("no claude")) });
    const quiet = await create("stille");
    await client.updatePin(quiet.id, { status: "in_progress", by: "agent" }); // taken via list_pins: no session
    const fresh = await create("fersk");
    await client.updatePin(fresh.id, { status: "in_progress", by: "agent" });
    const held = await begun(A);
    pastHookMemory(clock);
    rewrite(quiet, { updatedAt: new Date(Date.now() - ABANDONED_AFTER_MS - 60_000).toISOString() });
    const listed = await listPins(await connect(repo, daemon));
    expect(listed.split("\n")).toEqual([expect.stringMatching(new RegExp(`^#${quiet.number} «stille».* – ${ABANDONED_NOTE}$`))]);
    expect(listed).not.toContain(`#${fresh.number} `);
    expect(listed).not.toContain(`#${held.number} `); // not known whether A runs: not taken
  });
});

describe("the hook's queue line (#40 E)", () => {
  it("mentions a pin left by an ended session once per session, also to one that heard of it as new", async () => {
    const { clock, sessions, repo, create, begun, hook } = await setup();
    const queued = await create("i køen");
    expect(await hook(B)).toContain(`[Pek] 1 ny pin venter i køen for dette repoet (#${queued.number}).`);
    const left = await begun(A, "påbegynt av A");
    pastHookMemory(clock);
    await sessions.running(repo); // `claude agents` has answered once (the hook never waits for it)
    const out = await hook(B);
    expect(out).toContain(`[Pek] 1 pin i dette repoet er ${ABANDONED_NOTE} (#${left.number}). Hent dem med pek.list_pins`);
    expect(out).not.toContain(`#${queued.number}`);
    expect(await hook(B)).toBe("");
    const inC = await hook(C);
    expect(inC).toContain(`[Pek] 1 ny pin venter i køen for dette repoet (#${queued.number}). 1 pin er ${ABANDONED_NOTE} (#${left.number}). Hent dem`);
  });

  it("never waits for `claude agents`: until it has answered, a held pin is not mentioned", async () => {
    const { clock, daemon, begun, hook } = await setup({ agents: () => new Promise<string>(() => {}) });
    const left = await begun(A);
    pastHookMemory(clock);
    const started = performance.now();
    const response = await fetch(`${daemon.url}/deliver`, { method: "POST", headers: daemon.headers(), body: JSON.stringify({ repo: left.repo, sessionId: B }) });
    expect(performance.now() - started).toBeLessThan(300);
    expect(((await response.json()) as { waiting: unknown[] }).waiting).toEqual([]);
    expect(await hook(B)).toBe("");
  });
});

describe("an agent takes a pin from an ended session (#40 E)", () => {
  it("lets go of the ended session, so the 30 minutes hold it for the new agent and others leave it alone", async () => {
    const { repo, clock, daemon, client, begun } = await setup({ running: [B] });
    const pin = await begun(A);
    pastHookMemory(clock);
    const mcp = await connect(repo, daemon);
    expect(await listPins(mcp)).toContain(ABANDONED_NOTE);
    const taken = await client.updatePin(pin.id, { status: "in_progress", statusNote: "tar over", by: "agent" });
    expect(taken.deliverTo).toBeUndefined();
    expect(taken.deliveredTo).toBeUndefined();
    expect(await listPins(mcp)).toBe("Ingen pins med den statusen i dette repoet.");
  });

  it("keeps the session when it runs, or when the browser sets the status", async () => {
    const { clock, client, begun } = await setup({ running: [A] });
    const pin = await begun(A);
    pastHookMemory(clock); // only `claude agents` knows A now, and it lists A
    expect(await client.updatePin(pin.id, { status: "in_progress", by: "agent" })).toMatchObject({ deliverTo: A, deliveredTo: A });
    const other = await setup();
    const left = await other.begun(B);
    pastHookMemory(other.clock);
    expect(await other.client.updatePin(left.id, { status: "in_progress" })).toMatchObject({ deliverTo: B, deliveredTo: B });
  });
});
