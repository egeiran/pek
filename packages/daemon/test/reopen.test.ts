// #40 B, protocol 10: who set the status, reopening a pin, «Angre» right after saving, motion on a pin, and whether
// text edits are written.
import { Pin, PinCreate } from "@pek/shared";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MAX_IMAGE_BYTES } from "../src/refs.js";
import { DEFAULT_MAX_BODY_BYTES, PROTOCOL } from "../src/server.js";
import { SessionDirectory } from "../src/sessions.js";
import { MAX_PIN_FILMSTRIP_BYTES, MAX_SCREENSHOT_BYTES, PinStore, UNDO_CREATE_MS } from "../src/store.js";
import { TextEdits } from "../src/text-edit.js";
import { cleanupAll, fakeResolver, ORIGIN, pinCreate, startDaemon, tempDir, tempRepo, TINY_PNG_BASE64, type TestDaemon } from "./helpers.js";

afterEach(cleanupAll);

const A = "aaaaaaaa-1111-4111-8111-111111111111";
const B = "bbbbbbbb-2222-4222-8222-222222222222";

/** A daemon whose running sessions are `running` (as `claude agents --json` would list them in the repo). */
async function setup(options: { running?: string[]; textEdits?: TextEdits } = {}) {
  const repo = tempRepo();
  const sessions = new SessionDirectory(async () =>
    JSON.stringify((options.running ?? []).map((sessionId) => ({ sessionId, cwd: repo, kind: "interactive", status: "idle", startedAt: 1 }))),
  );
  const daemon = await startDaemon({ resolver: fakeResolver({ [ORIGIN]: repo }), sessions, textEdits: options.textEdits });
  return { repo, daemon };
}

function call(daemon: TestDaemon, method: string, path: string, body?: unknown): Promise<Response> {
  return fetch(`${daemon.url}${path}`, { method, headers: daemon.headers(), ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}

async function create(daemon: TestDaemon, overrides: Record<string, unknown> = {}): Promise<Pin> {
  const response = await call(daemon, "POST", "/pins", pinCreate(overrides));
  expect(response.status).toBe(201);
  return Pin.parse(await response.json());
}

async function patch(daemon: TestDaemon, id: string, body: unknown): Promise<Pin> {
  const response = await call(daemon, "PATCH", `/pins/${id}`, body);
  expect(response.status).toBe(200);
  return Pin.parse(await response.json());
}

describe("who set the status (statusBy, #40)", () => {
  it("is the user from the browser, the agent from MCP, and changes only with the status", async () => {
    const { daemon } = await setup();
    const pin = await create(daemon);
    expect(pin.statusBy).toBeUndefined();
    expect((await patch(daemon, pin.id, { status: "wontfix", statusNote: "Utenfor oppgaven", by: "agent" })).statusBy).toBe("agent");
    // The note alone does not change who set the status.
    expect((await patch(daemon, pin.id, { statusNote: "Utenfor oppgaven, se #2", by: "user" })).statusBy).toBe("agent");
    expect((await patch(daemon, pin.id, { status: "open" })).statusBy).toBe("user");
  });

  it("is the agent when it asks, and the user when the answer comes", async () => {
    const { daemon } = await setup();
    const pin = await create(daemon);
    const asked = Pin.parse(await (await call(daemon, "POST", `/pins/${pin.id}/messages`, { from: "agent", text: "Hvilken farge?" })).json());
    expect(asked.statusBy).toBe("agent");
    const answered = Pin.parse(await (await call(daemon, "POST", `/pins/${pin.id}/messages`, { from: "user", text: "Grønn" })).json());
    expect(answered.statusBy).toBe("user");
  });
});

describe("reopening (#40): «Hent tilbake», «Ikke fikset», «Sett tilbake i køen»", () => {
  it("brings a pin sent to a running session back to that session, not delivered, without the old note", async () => {
    const { daemon } = await setup({ running: [A] });
    const pin = await create(daemon);
    await call(daemon, "POST", `/pins/${pin.id}/send`, { to: "session", sessionId: A });
    await call(daemon, "POST", "/deliver", { repo: pin.repo, sessionId: A });
    await patch(daemon, pin.id, { status: "fixed", statusNote: "Grønn nå", by: "agent" });
    const reopened = await patch(daemon, pin.id, { reopen: "session" });
    expect(reopened).toMatchObject({ status: "open", statusBy: "user", delivered: false, deliverTo: A });
    expect(reopened.statusNote).toBeUndefined();
    // That session's hook brings it with its next prompt.
    const delivered = (await (await call(daemon, "POST", "/deliver", { repo: pin.repo, sessionId: A })).json()) as { pins: Pin[] };
    expect(delivered.pins.map((p) => p.id)).toEqual([pin.id]);
  });

  it("puts it in the queue when that session no longer runs, and always with «queue»", async () => {
    const { daemon } = await setup({ running: [B] });
    const pin = await create(daemon);
    // Sent to A, which is not running (a session the hook saw in the last two hours counts as running, as in /sessions).
    await call(daemon, "POST", `/pins/${pin.id}/send`, { to: "session", sessionId: A });
    await patch(daemon, pin.id, { status: "wontfix", by: "agent" });
    const gone = await patch(daemon, pin.id, { reopen: "session" });
    expect(gone).toMatchObject({ status: "open", delivered: false });
    expect(gone.deliverTo).toBeUndefined();
    expect(gone.deliveredTo).toBeUndefined();

    const other = await create(daemon);
    await call(daemon, "POST", `/pins/${other.id}/send`, { to: "session", sessionId: B });
    await call(daemon, "POST", "/deliver", { repo: other.repo, sessionId: B });
    await patch(daemon, other.id, { status: "in_progress", by: "agent" });
    const queued = await patch(daemon, other.id, { reopen: "queue" }); // B runs, but «Sett tilbake i køen» is the queue
    expect(queued.deliverTo).toBeUndefined();
    expect(queued.status).toBe("open");
  });

  it("tells sessions about a queue pin again", async () => {
    const { daemon } = await setup();
    const pin = await create(daemon);
    const first = (await (await call(daemon, "POST", "/deliver", { repo: pin.repo, sessionId: A })).json()) as { waiting: { id: string }[] };
    expect(first.waiting.map((w) => w.id)).toEqual([pin.id]);
    const again = (await (await call(daemon, "POST", "/deliver", { repo: pin.repo, sessionId: A })).json()) as { waiting: unknown[] };
    expect(again.waiting).toEqual([]);
    await patch(daemon, pin.id, { status: "wontfix" });
    await patch(daemon, pin.id, { reopen: "queue" });
    const told = (await (await call(daemon, "POST", "/deliver", { repo: pin.repo, sessionId: A })).json()) as { waiting: { id: string }[] };
    expect(told.waiting.map((w) => w.id)).toEqual([pin.id]);
  });

  it("refuses reopen together with a status or a delivery", async () => {
    const { daemon } = await setup();
    const pin = await create(daemon);
    expect((await call(daemon, "PATCH", `/pins/${pin.id}`, { reopen: "queue", status: "fixed" })).status).toBe(400);
    expect((await call(daemon, "PATCH", `/pins/${pin.id}`, { reopen: "queue", delivered: true })).status).toBe(400);
    expect((await call(daemon, "PATCH", `/pins/${pin.id}`, { reopen: "now" })).status).toBe(400);
  });
});

describe("«Angre» right after saving (DELETE /pins/:id, #40)", () => {
  it("removes a new pin that no session has had, with its pictures, and writes the queue again", async () => {
    const { repo, daemon } = await setup();
    const keep = await create(daemon, { comment: "blir" });
    const pin = await create(daemon, { comment: "angres", screenshotPngBase64: TINY_PNG_BASE64, filmstripPngBase64: TINY_PNG_BASE64 });
    expect(readdirSync(join(repo, ".pek", "shots")).filter((name) => name.startsWith(`${pin.id}.`))).toHaveLength(2);
    const response = await call(daemon, "DELETE", `/pins/${pin.id}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: pin.id });
    expect(existsSync(join(repo, ".pek", "pins", `${pin.id}.json`))).toBe(false);
    expect(readdirSync(join(repo, ".pek", "shots")).filter((name) => name.startsWith(`${pin.id}.`))).toEqual([]);
    expect((await call(daemon, "GET", `/pins/${pin.id}`)).status).toBe(404);
    expect((await call(daemon, "GET", `/pins/${keep.id}`)).status).toBe(200);
    const queue = readFileSync(join(repo, ".pek", "QUEUE.md"), "utf8");
    expect(queue).toContain("blir");
    expect(queue).not.toContain("angres");
    expect((await call(daemon, "DELETE", `/pins/${pin.id}`)).status).toBe(404);
  });

  it("refuses a pin sent to a session, or one a session has had: «Fjern» it instead", async () => {
    const { daemon } = await setup();
    const sent = await create(daemon);
    await call(daemon, "POST", `/pins/${sent.id}/send`, { to: "session", sessionId: A });
    const refused = await call(daemon, "DELETE", `/pins/${sent.id}`);
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { error: string }).error).toBe("delivered");
    const delivered = await create(daemon);
    await call(daemon, "POST", "/deliver", { repo: delivered.repo }); // an old hook: every queue pin, delivered
    expect((await call(daemon, "DELETE", `/pins/${delivered.id}`)).status).toBe(409);
  });

  it("refuses after two minutes", async () => {
    const repo = tempRepo();
    const store = new PinStore(tempDir("pek-home-"));
    await store.init();
    const pin = await store.create(repo, pinCreate() as never);
    await expect(store.remove(pin.id, Date.parse(pin.createdAt) + UNDO_CREATE_MS + 1)).rejects.toMatchObject({ code: "too_late" });
    await store.remove(pin.id, Date.parse(pin.createdAt) + UNDO_CREATE_MS - 1);
    expect(await store.get(pin.id)).toBeNull();
  });
});

describe("motion on a pin (#40 F, protocol 10)", () => {
  it("keeps the filmstrip beside the picture and gives it with ?filmstrip=1", async () => {
    const { repo, daemon } = await setup();
    const pin = await create(daemon, { screenshotPngBase64: TINY_PNG_BASE64, filmstripPngBase64: TINY_PNG_BASE64 });
    expect(pin.lazy).toMatchObject({ hasScreenshot: true, hasFilmstrip: true });
    expect(existsSync(join(repo, ".pek", "shots", `${pin.id}.strip.png`))).toBe(true);
    const strip = await call(daemon, "GET", `/pins/${pin.id}/screenshot?filmstrip=1`);
    expect(strip.status).toBe(200);
    expect(strip.headers.get("content-type")).toBe("image/png");
    const without = await create(daemon, { screenshotPngBase64: TINY_PNG_BASE64 });
    expect(without.lazy.hasFilmstrip).toBeUndefined();
    expect((await call(daemon, "GET", `/pins/${without.id}/screenshot?filmstrip=1`)).status).toBe(404);
  });

  it("refuses a filmstrip that is not a PNG", async () => {
    const { daemon } = await setup();
    const response = await call(daemon, "POST", "/pins", pinCreate({ filmstripPngBase64: Buffer.from("not a png").toString("base64") }));
    expect(response.status).toBe(400);
  });

  it("caps the strip like a reference's filmstrip: one too big is dropped with a log line, and the pin is saved with its picture", async () => {
    const repo = tempRepo();
    const lines: string[] = [];
    const store = new PinStore(tempDir("pek-home-"), (line) => lines.push(line));
    await store.init();
    expect(MAX_PIN_FILMSTRIP_BYTES).toBe(MAX_IMAGE_BYTES.filmstrip);
    // Under the screenshot's cap, over the filmstrip's: before #40 F this went through.
    const big = pngOf(MAX_PIN_FILMSTRIP_BYTES + 1).toString("base64");
    const pin = await store.create(repo, PinCreate.parse(pinCreate({ comment: "hakker", screenshotPngBase64: TINY_PNG_BASE64, filmstripPngBase64: big })));
    expect(pin).toMatchObject({ comment: "hakker", lazy: { hasScreenshot: true } });
    expect(pin.lazy.hasFilmstrip).toBeUndefined();
    expect(existsSync(join(repo, ".pek", "shots", `${pin.id}.strip.png`))).toBe(false);
    expect(lines).toContainEqual(expect.stringMatching(/^filmstripen er for stor \(\d+ byte\), lagrer pinen uten$/));
    // At the cap it is kept.
    const fits = await store.create(repo, PinCreate.parse(pinCreate({ filmstripPngBase64: pngOf(MAX_PIN_FILMSTRIP_BYTES).toString("base64") })));
    expect(fits.lazy.hasFilmstrip).toBe(true);
  });

  it("takes a picture and a strip at their caps in one body", async () => {
    const { repo, daemon } = await setup();
    expect(DEFAULT_MAX_BODY_BYTES).toBeGreaterThan(((MAX_SCREENSHOT_BYTES + MAX_PIN_FILMSTRIP_BYTES) * 4) / 3);
    const pin = await create(daemon, {
      screenshotPngBase64: pngOf(MAX_SCREENSHOT_BYTES).toString("base64"),
      filmstripPngBase64: pngOf(MAX_PIN_FILMSTRIP_BYTES).toString("base64"),
    });
    expect(pin.lazy).toMatchObject({ hasScreenshot: true, hasFilmstrip: true });
    expect(statSync(join(repo, ".pek", "shots", `${pin.id}.png`)).size).toBe(MAX_SCREENSHOT_BYTES);
    expect(statSync(join(repo, ".pek", "shots", `${pin.id}.strip.png`)).size).toBe(MAX_PIN_FILMSTRIP_BYTES);
  });
});

/** PNG magic and then zeros, `bytes` long: enough for the daemon, which only checks the magic and the size. */
function pngOf(bytes: number): Buffer {
  const png = Buffer.alloc(bytes);
  Buffer.from(TINY_PNG_BASE64, "base64").copy(png, 0, 0, 8);
  return png;
}

describe("/health says whether text edits are written (#40)", () => {
  it("off without text edits or with writing off, on when it writes", async () => {
    const health = async (daemon: TestDaemon) => (await (await call(daemon, "GET", "/health")).json()) as Record<string, unknown>;
    expect(await health((await setup()).daemon)).toEqual({ ok: true, version: "test", protocol: PROTOCOL, textEdits: { write: false } });
    expect((await health((await setup({ textEdits: new TextEdits(() => {}, () => false) })).daemon)).textEdits).toEqual({ write: false });
    expect((await health((await setup({ textEdits: new TextEdits(() => {}, () => true) })).daemon)).textEdits).toEqual({ write: true });
    expect(PROTOCOL).toBe(10);
  });
});
