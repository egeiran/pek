// Questions in the thread (plan §7.10): the agent asks on the pin, the user answers on the page, and
// the answer reaches the session that asked — through get_replies, or the hook at its next prompt.
import { LIMITS, Pin, summarizePin } from "@pek/shared";
import { writeFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { DaemonClient } from "../src/client.js";
import { hookOutput } from "../src/hook.js";
import { cleanupAll, fakeResolver, ORIGIN, pinCreate, startDaemon, tempRepo } from "./helpers.js";

afterEach(cleanupAll);

const A = "aaaaaaaa-1111-4111-8111-111111111111";
const B = "bbbbbbbb-2222-4222-8222-222222222222";

async function setup() {
  const repo = tempRepo();
  const daemon = await startDaemon({ resolver: fakeResolver({ [ORIGIN]: repo }) });
  const client = new DaemonClient({ baseUrl: daemon.url, token: daemon.token });
  const post = (path: string, body?: unknown) =>
    fetch(`${daemon.url}${path}`, { method: "POST", headers: daemon.headers(), body: body === undefined ? undefined : JSON.stringify(body) });
  const create = async (comment = "gjør prisen tydeligere") => Pin.parse(await (await post("/pins", pinCreate({ comment }))).json());
  const reply = async (id: string, text: string) => Pin.parse(await (await post(`/pins/${id}/messages`, { from: "user", text })).json());
  const hook = (sessionId: string) => hookOutput(JSON.stringify({ cwd: repo, session_id: sessionId }), client);
  const stop = (sessionId?: string) => hookOutput(JSON.stringify({ cwd: repo, session_id: sessionId, hook_event_name: "Stop", stop_hook_active: false }), client);
  return { repo, daemon, client, post, create, reply, hook, stop };
}

describe("questions in the thread", () => {
  it("routes the answer back to the session that had the pin, once", async () => {
    const { client, post, create, reply, hook } = await setup();
    const pin = await create();
    await post(`/pins/${pin.id}/send`, { to: "session", sessionId: A });
    expect(await hook(A)).toContain(`#${pin.number}`); // delivered to A
    const asked = await client.ask(pin.id, "Tallet eller hele kortet?");
    expect(asked).toMatchObject({ status: "needs_input", thread: [{ from: "agent", text: "Tallet eller hele kortet?" }] });
    expect(summarizePin(asked)).toContain("agenten spurte: «Tallet eller hele kortet?»");

    const answered = await reply(pin.id, "Hele kortet");
    expect(answered).toMatchObject({ status: "open", delivered: false, deliverTo: A });
    expect(await hook(B)).not.toContain("Hele kortet"); // another session does not get it
    const out = await hook(A);
    expect(out).toContain(`[Pek] Brukeren svarte i nettleseren på spørsmålet på #${pin.number}:`);
    expect(out).toContain("brukeren svarte: «Hele kortet»");
    expect(out).toContain("Fortsett med den hvis det passer");
    expect(await hook(A)).toBe(""); // once
  });

  it("get_replies returns the answers since the last question and counts as delivery", async () => {
    const { client, post, create, reply, hook } = await setup();
    const pin = await create();
    await post(`/pins/${pin.id}/send`, { to: "session", sessionId: A });
    await hook(A);
    expect((await client.replies(pin.id)).replies).toEqual([]);
    await client.ask(pin.id, "Tallet eller hele kortet?");
    await reply(pin.id, "Hele kortet");
    await reply(pin.id, "og gjør den grønn");
    const { replies } = await client.replies(pin.id);
    expect(replies.map((r) => r.text)).toEqual(["Hele kortet", "og gjør den grønn"]);
    expect(await hook(A)).toBe(""); // the agent already has it
    await client.ask(pin.id, "Hvilken grønn?");
    expect((await client.replies(pin.id)).replies).toEqual([]); // only since the latest question
  });

  it("an answer on a queue pin is mentioned to sessions again, and a comment on an active pin changes nothing else", async () => {
    const { client, create, reply, hook } = await setup();
    const pin = await create();
    expect(await hook(B)).toContain(`#${pin.number}`); // the queue line
    expect(await hook(B)).toBe("");
    await client.ask(pin.id, "Hvilken pris?");
    const answered = await reply(pin.id, "199 kr");
    expect(answered).toMatchObject({ status: "open", delivered: false });
    expect(answered.deliverTo).toBeUndefined(); // nobody had it: back in the queue
    expect(await hook(B)).toContain(`#${pin.number}`);
    const note = await reply(pin.id, "og den på 169 kr");
    expect(note.status).toBe("open");
  });

  it.each(["in_progress", "fixed"] as const)("an answer still reaches the session when the agent set %s after asking (the page's field is up to 2 s old)", async (status) => {
    const { client, post, create, reply, hook } = await setup();
    const pin = await create();
    await post(`/pins/${pin.id}/send`, { to: "session", sessionId: A });
    await hook(A);
    await client.ask(pin.id, "Tallet eller hele kortet?");
    await client.updatePin(pin.id, { status }); // e.g. the agent's wait ran out and it went ahead
    const answered = await reply(pin.id, "Hele kortet");
    expect(answered).toMatchObject({ status: status === "in_progress" ? "in_progress" : "open", delivered: false, deliverTo: A });
    expect(await hook(A)).toContain("brukeren svarte: «Hele kortet»");
  });

  it("an answer on a queue pin comes with the next message, in full, once in every session of the repo (#40 E)", async () => {
    const { client, create, reply, hook } = await setup();
    const pin = await create();
    const other = await create("en annen");
    expect(await hook(A)).toContain("[Pek] 2 nye pins venter i køen for dette repoet (#1, #2).");
    await hook(B);
    await client.ask(pin.id, "Hvilken pris?"); // an agent that took it via list_pins: nobody knows which session
    await reply(pin.id, "199 kr");
    for (const session of [A, B]) {
      const out = await hook(session);
      expect(out.split("\n")).toEqual([
        `[Pek] Brukeren svarte i nettleseren på spørsmålet på #${pin.number} (en pin i køen for dette repoet):`,
        summarizePin(await client.getPin(pin.id)),
        "Svaret gjelder et spørsmål en agent stilte på pinen. Var det du som spurte, fortsett hvis det passer med det brukeren skriver nå, og sett status selv; ellers vent til brukeren ber om det.",
        "",
      ]);
      expect(out).toContain("brukeren svarte: «199 kr»");
      expect(out).not.toContain(`#${other.number}`); // told already
      expect(await hook(session)).toBe(""); // once
    }
    // A session that never heard of the queue gets the answer whole, and the other pin by number.
    const C = "cccccccc-3333-4333-8333-333333333333";
    const inC = await hook(C);
    expect(inC).toContain("brukeren svarte: «199 kr»");
    expect(inC).toContain(`[Pek] 1 ny pin venter i køen for dette repoet (#${other.number}).`);
    expect(inC.trimEnd().split("\n").at(-1)).toBe("Ikke gjør noe med dem før brukeren ber om det.");
  });

  it("an answer on a queue pin the agent already read with get_replies is not repeated by the hook (#40 E)", async () => {
    const { client, create, reply, hook } = await setup();
    const pin = await create();
    await hook(A);
    await client.ask(pin.id, "Hvilken pris?");
    await reply(pin.id, "199 kr");
    expect((await client.replies(pin.id)).replies.map((r) => r.text)).toEqual(["199 kr"]);
    expect(await hook(A)).toBe("");
    expect(await hook(B)).toBe("");
  });

  it("an answer on a queue pin the agent set in_progress goes back to the queue, where list_pins sees it", async () => {
    const { client, create, reply, hook } = await setup();
    const pin = await create();
    await client.ask(pin.id, "Hvilken pris?");
    await client.updatePin(pin.id, { status: "in_progress" });
    expect(await reply(pin.id, "199 kr")).toMatchObject({ status: "open", delivered: false });
    expect(await hook(B)).toContain(`#${pin.number}`);
  });

  it("get_replies does not take a pin the user has since sent to another session", async () => {
    const { client, post, create, reply, hook } = await setup();
    const pin = await create();
    await post(`/pins/${pin.id}/send`, { to: "session", sessionId: A });
    await hook(A);
    await client.ask(pin.id, "Tallet eller hele kortet?");
    await reply(pin.id, "Hele kortet");
    expect((await client.replies(pin.id)).replies).toHaveLength(1); // A has the answer
    await post(`/pins/${pin.id}/send`, { to: "session", sessionId: B });
    expect((await client.replies(pin.id)).replies).toHaveLength(1); // A asks again (or an old wait)
    expect(await client.getPin(pin.id)).toMatchObject({ delivered: false, deliverTo: B });
    expect(await hook(B)).toContain(`#${pin.number}`);
  });

  it("a full thread is a 409, not an internal error", async () => {
    const { daemon, post, create } = await setup();
    const pin = await create();
    const file = `${pin.repo}/.pek/pins/${pin.id}.json`;
    const at = new Date().toISOString();
    const thread = Array.from({ length: LIMITS.thread }, (_, i) => ({ from: i % 2 ? "user" : "agent", text: `m${i}`, at }));
    writeFileSync(file, JSON.stringify({ ...pin, status: "needs_input", thread }));
    for (const from of ["user", "agent"]) {
      const response = await post(`/pins/${pin.id}/messages`, { from, text: "en til" });
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ error: "thread_full" });
    }
    const stored = (await (await fetch(`${daemon.url}/pins/${pin.id}`, { headers: daemon.headers() })).json()) as { thread: unknown[] };
    expect(stored.thread).toHaveLength(LIMITS.thread);
  });

  it("validates messages and refuses unknown pins", async () => {
    const { post, create } = await setup();
    const pin = await create();
    expect((await post(`/pins/${pin.id}/messages`, { from: "user", text: "   " })).status).toBe(400);
    expect((await post(`/pins/${pin.id}/messages`, { from: "system", text: "x" })).status).toBe(400);
    expect((await post("/pins/nope/replies")).status).toBe(404);
  });
});

describe("the Stop hook: pins sent to a busy session are picked up when its turn ends", () => {
  it("continues the turn with the pins sent to this session, once, and only for this session", async () => {
    const { post, create, hook, stop } = await setup();
    expect(await stop(A)).toBe("");
    const pin = await create("gjør knappen grønn");
    await post(`/pins/${pin.id}/send`, { to: "session", sessionId: A });
    expect(await stop(B)).toBe("");
    expect(await stop()).toBe(""); // no session id: nothing to aim at
    const out = JSON.parse(await stop(A)) as { decision: string; reason: string };
    expect(out.decision).toBe("block");
    expect(out.reason).toContain(`#${pin.number} «gjør knappen grønn»`);
    expect(out.reason).toContain("Ikke start på det ennå");
    expect(out.reason).toContain("spør om du skal ta det nå");
    expect(await stop(A)).toBe(""); // delivered: the next turn end lets the agent stop
    expect(await hook(A)).toBe(""); // and the next prompt does not repeat it
  });

  it("never continues a turn for the queue, and leaves the queue's line for the next prompt", async () => {
    const { create, hook, stop } = await setup();
    const pin = await create();
    expect(await stop(A)).toBe("");
    expect(await hook(A)).toContain(`#${pin.number}`); // still mentioned once at the next prompt
  });

  it("delivers nothing on an event whose output nobody reads, and knows Stop without its name", async () => {
    const { client, post, create, repo, hook } = await setup();
    const pin = await create("gjør knappen grønn");
    await post(`/pins/${pin.id}/send`, { to: "session", sessionId: A });
    for (const hook_event_name of ["SubagentStop", "SessionStart", "PreCompact", "Notification"]) {
      expect(await hookOutput(JSON.stringify({ cwd: repo, session_id: A, hook_event_name, stop_hook_active: false }), client)).toBe("");
    }
    expect((await client.getPin(pin.id)).delivered).toBe(false); // still there for the real hook
    // An older Claude Code without hook_event_name: Stop input has stop_hook_active, a prompt's has not.
    const out = JSON.parse(await hookOutput(JSON.stringify({ cwd: repo, session_id: A, stop_hook_active: false }), client)) as { decision: string };
    expect(out.decision).toBe("block");
    const next = await create("og den røde");
    await post(`/pins/${next.id}/send`, { to: "session", sessionId: A });
    expect(await hook(A)).toContain(`#${next.number} «og den røde»`);
  });

  it("brings the user's answer to a question when the agent ends a turn", async () => {
    const { client, post, create, reply, hook, stop } = await setup();
    const pin = await create();
    await post(`/pins/${pin.id}/send`, { to: "session", sessionId: A });
    await hook(A);
    await client.ask(pin.id, "Tallet eller hele kortet?");
    await reply(pin.id, "Hele kortet");
    const out = JSON.parse(await stop(A)) as { reason: string };
    expect(out.reason).toContain("brukeren svarte: «Hele kortet»");
    expect(out.reason).toContain("spør brukeren om du skal fortsette");
  });
});
