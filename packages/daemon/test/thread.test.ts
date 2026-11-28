// Questions in the thread (plan §7.10): the agent asks on the pin, the user answers on the page, and
// the answer reaches the session that asked — through get_replies, or the hook at its next prompt.
import { Pin, summarizePin } from "@pek/shared";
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
