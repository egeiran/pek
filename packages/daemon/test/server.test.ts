import { Pin } from "@pek/shared";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PROTOCOL } from "../src/server.js";
import { cleanupAll, fakeResolver, ORIGIN, pinCreate, startDaemon, tempRepo, TINY_PNG_BASE64, type TestDaemon } from "./helpers.js";

afterEach(cleanupAll);

async function setup() {
  const repo = tempRepo();
  const daemon = await startDaemon({ resolver: fakeResolver({ [ORIGIN]: repo }) });
  return { repo, daemon };
}

async function post(daemon: TestDaemon, body: unknown): Promise<Response> {
  return fetch(`${daemon.url}/pins`, { method: "POST", headers: daemon.headers(), body: JSON.stringify(body) });
}

async function createPin(daemon: TestDaemon, overrides: Record<string, unknown> = {}): Promise<Pin> {
  const response = await post(daemon, pinCreate(overrides));
  expect(response.status).toBe(201);
  return Pin.parse(await response.json());
}

/** Raw request so we can send a forged Host header (fetch does not allow it). */
function rawGet(port: number, path: string, headers: Record<string, string>): Promise<{ status: number; headers: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: "127.0.0.1", port, path, headers }, (res) => {
      res.resume();
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers }));
    });
    req.on("error", reject);
    req.end();
  });
}

describe("security boundary", () => {
  it("requires the token on every route, including /health", async () => {
    const { daemon } = await setup();
    expect((await fetch(`${daemon.url}/health`)).status).toBe(401);
    expect((await fetch(`${daemon.url}/health`, { headers: { "x-pek-token": "wrong" } })).status).toBe(401);
    expect((await fetch(`${daemon.url}/pins?repo=/tmp`)).status).toBe(401);
    const ok = await fetch(`${daemon.url}/health`, { headers: daemon.headers() });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true, version: "test", protocol: PROTOCOL, textEdits: { write: false } });
  });

  it("rejects a foreign Host header (DNS rebinding) and accepts localhost", async () => {
    const { daemon } = await setup();
    const token = { "x-pek-token": daemon.token };
    expect((await rawGet(daemon.port, "/health", { ...token, host: `evil.example:${daemon.port}` })).status).toBe(403);
    expect((await rawGet(daemon.port, "/health", { ...token, host: "127.0.0.1:1" })).status).toBe(403);
    expect((await rawGet(daemon.port, "/health", { ...token, host: `localhost:${daemon.port}` })).status).toBe(200);
  });

  it("never sends CORS headers, not even to a preflight", async () => {
    const { daemon } = await setup();
    const responses = [
      await fetch(`${daemon.url}/health`, { headers: { ...daemon.headers(), origin: "https://evil.example" } }),
      await fetch(`${daemon.url}/pins`, {
        method: "OPTIONS",
        headers: { origin: "https://evil.example", "access-control-request-method": "POST" },
      }),
    ];
    for (const response of responses) {
      const corsHeaders = [...response.headers.keys()].filter((key) => key.startsWith("access-control-"));
      expect(corsHeaders).toEqual([]);
    }
  });

  it("requires a JSON content type for bodies", async () => {
    const { daemon } = await setup();
    const response = await fetch(`${daemon.url}/pins`, {
      method: "POST",
      headers: { "x-pek-token": daemon.token, "content-type": "text/plain" },
      body: JSON.stringify(pinCreate()),
    });
    expect(response.status).toBe(415);
  });

  it("answers 413 to an oversized body", async () => {
    const repo = tempRepo();
    const daemon = await startDaemon({ resolver: fakeResolver({ [ORIGIN]: repo }), maxBodyBytes: 1024 });
    const response = await post(daemon, pinCreate({ comment: "x".repeat(5000) }));
    expect(response.status).toBe(413);
  });

  it("rejects ids that could escape .pek/pins", async () => {
    const { daemon } = await setup();
    for (const id of ["..%2F..%2Fetc", "a.b", "..%5C..%5Cetc", "%00", "%E0", "%41bc"]) {
      expect((await fetch(`${daemon.url}/pins/${id}`, { headers: daemon.headers() })).status).toBe(400);
    }
    // Dot segments are normalised away by URL parsing before routing: never a file read.
    const raw = await rawGet(daemon.port, "/pins/%2e%2e/%2e%2e/etc/passwd", { "x-pek-token": daemon.token, host: `127.0.0.1:${daemon.port}` });
    expect(raw.status).toBe(404);
  });

  it("only accepts repo roots of real git repos as the repo parameter", async () => {
    const { repo, daemon } = await setup();
    const get = (value: string) => fetch(`${daemon.url}/pins?repo=${encodeURIComponent(value)}`, { headers: daemon.headers() });
    expect((await get(repo)).status).toBe(200);
    expect((await get("relative/path")).status).toBe(400);
    expect((await get(join(repo, "sub"))).status).toBe(400);
    expect((await get("/")).status).toBe(400);
    expect((await fetch(`${daemon.url}/pins`, { headers: daemon.headers() })).status).toBe(400);
  });
});

describe("POST /pins", () => {
  it("creates a pin with server-owned fields, a file in .pek/pins and QUEUE.md", async () => {
    const { repo, daemon } = await setup();
    const pin = await createPin(daemon, { id: "evil", number: 99, repo: "/etc", status: "fixed", delivered: true });
    expect(pin.id).toMatch(/^[0-9a-zA-Z]{10}$/);
    expect(pin).toMatchObject({ number: 1, repo, status: "open", delivered: false, sendNow: false });
    expect(pin.lazy.hasScreenshot).toBe(false);
    expect(Pin.parse(JSON.parse(readFileSync(join(repo, ".pek", "pins", `${pin.id}.json`), "utf8")))).toEqual(pin);
    const queue = readFileSync(join(repo, ".pek", "QUEUE.md"), "utf8");
    expect(queue).toContain(`#1 «gjør denne mindre og mer diskret» – NavButton (Header > NavMenu) – button.px-4 – / [open] (id: ${pin.id})`);
    // No temp files left behind by the atomic writes.
    expect(readdirSync(join(repo, ".pek", "pins")).filter((name) => name.endsWith(".tmp"))).toEqual([]);
  });

  it("adds .pek/ to .git/info/exclude once and never touches .gitignore", async () => {
    const { repo, daemon } = await setup();
    await createPin(daemon);
    await createPin(daemon);
    const exclude = readFileSync(join(repo, ".git", "info", "exclude"), "utf8");
    expect(exclude.split("\n").filter((line) => line === ".pek/")).toHaveLength(1);
    expect(existsSync(join(repo, ".gitignore"))).toBe(false);
  });

  it("numbers pins per repo, also under parallel requests", async () => {
    const { daemon } = await setup();
    const pins = await Promise.all(Array.from({ length: 8 }, () => createPin(daemon)));
    expect(pins.map((pin) => pin.number).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(new Set(pins.map((pin) => pin.id)).size).toBe(8);
  });

  it("stores a screenshot and serves it as PNG", async () => {
    const { repo, daemon } = await setup();
    const pin = await createPin(daemon, { screenshotPngBase64: TINY_PNG_BASE64 });
    expect(pin.lazy.hasScreenshot).toBe(true);
    expect(existsSync(join(repo, ".pek", "shots", `${pin.id}.png`))).toBe(true);
    const response = await fetch(`${daemon.url}/pins/${pin.id}/screenshot`, { headers: daemon.headers() });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await response.arrayBuffer())).toEqual(Buffer.from(TINY_PNG_BASE64, "base64"));
  });

  it("rejects a screenshot that is not a PNG", async () => {
    const { daemon } = await setup();
    const response = await post(daemon, pinCreate({ screenshotPngBase64: Buffer.from("<svg/>").toString("base64") }));
    expect(response.status).toBe(400);
  });

  it("returns 404 for the screenshot of a pin without one", async () => {
    const { daemon } = await setup();
    const pin = await createPin(daemon);
    expect((await fetch(`${daemon.url}/pins/${pin.id}/screenshot`, { headers: daemon.headers() })).status).toBe(404);
  });

  it("answers 422 when no repo serves the page's origin", async () => {
    const { daemon } = await setup();
    const response = await post(daemon, pinCreate({ page: { ...pinCreate().page, url: "http://localhost:9999/", origin: "http://localhost:9999" } }));
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ error: "no_repo" });
  });

  it("validates the body with the shared schema", async () => {
    const { daemon } = await setup();
    expect((await post(daemon, pinCreate({ comment: "" }))).status).toBe(400);
    expect((await post(daemon, { comment: "x" })).status).toBe(400);
    const tooLong = pinCreate();
    (tooLong.target as { componentChain: string[] }).componentChain = ["A", "B", "C", "D", "E", "F", "G"];
    expect((await post(daemon, tooLong)).status).toBe(400);
    const bad = await fetch(`${daemon.url}/pins`, { method: "POST", headers: daemon.headers(), body: "{not json" });
    expect(bad.status).toBe(400);
  });
});

describe("reading and updating pins", () => {
  it("lists pins sorted by number and filters by status", async () => {
    const { repo, daemon } = await setup();
    const first = await createPin(daemon);
    const second = await createPin(daemon, { comment: "feil farge på hover" });
    await fetch(`${daemon.url}/pins/${first.id}`, { method: "PATCH", headers: daemon.headers(), body: JSON.stringify({ status: "fixed" }) });
    const list = async (query: string) =>
      ((await (await fetch(`${daemon.url}/pins?repo=${encodeURIComponent(repo)}${query}`, { headers: daemon.headers() })).json()) as Pin[]).map((pin) => pin.number);
    expect(await list("")).toEqual([1, 2]);
    expect(await list("&status=open,needs_input")).toEqual([2]);
    expect(await list("&status=fixed")).toEqual([1]);
    expect((await fetch(`${daemon.url}/pins?repo=${encodeURIComponent(repo)}&status=done`, { headers: daemon.headers() })).status).toBe(400);
    expect(second.number).toBe(2);
  });

  it("PATCH updates status and note; a new status without a note clears the old note", async () => {
    const { repo, daemon } = await setup();
    const pin = await createPin(daemon);
    const patch = async (body: unknown) =>
      fetch(`${daemon.url}/pins/${pin.id}`, { method: "PATCH", headers: daemon.headers(), body: JSON.stringify(body) });

    const fixed = Pin.parse(await (await patch({ status: "fixed", statusNote: "Mindre padding" })).json());
    expect(fixed).toMatchObject({ status: "fixed", statusNote: "Mindre padding" });
    expect(fixed.updatedAt >= pin.updatedAt).toBe(true);
    expect(readFileSync(join(repo, ".pek", "QUEUE.md"), "utf8")).toContain("Ingen åpne pins.");

    const reopened = Pin.parse(await (await patch({ status: "open" })).json());
    expect(reopened.statusNote).toBeUndefined();
    expect((await patch({ status: "done" })).status).toBe(400);
    expect((await fetch(`${daemon.url}/pins/nope123456`, { method: "PATCH", headers: daemon.headers(), body: "{}" })).status).toBe(404);
  });

  it("PATCH changes the user's comment on an active pin; a delivered one is delivered again, an inactive one is refused", async () => {
    const { repo, daemon } = await setup();
    const pin = await createPin(daemon);
    const patch = async (id: string, body: unknown) =>
      fetch(`${daemon.url}/pins/${id}`, { method: "PATCH", headers: daemon.headers(), body: JSON.stringify(body) });
    const changed = Pin.parse(await (await patch(pin.id, { comment: "  gjør den grønn  " })).json());
    expect(changed.comment).toBe("gjør den grønn");
    expect(readFileSync(join(repo, ".pek", "QUEUE.md"), "utf8")).toContain("gjør den grønn");
    expect((await patch(pin.id, { comment: "" })).status).toBe(400);
    // Sent to a session and delivered: the session's hook brings it again, with the new words.
    const session = "3f0c0a3e-3c55-4f3c-9d3a-2a2f2c9a1b11";
    await patch(pin.id, { delivered: true });
    const sent = await createPin(daemon);
    await fetch(`${daemon.url}/pins/${sent.id}/send`, { method: "POST", headers: daemon.headers(), body: JSON.stringify({ to: "session", sessionId: session }) });
    const delivered = (await (await fetch(`${daemon.url}/deliver`, { method: "POST", headers: daemon.headers(), body: JSON.stringify({ repo, sessionId: session }) })).json()) as { pins: Pin[] };
    expect(delivered.pins.map((p) => p.id)).toEqual([sent.id]);
    const again = Pin.parse(await (await patch(sent.id, { comment: "gjør den blå i stedet" })).json());
    expect(again.delivered).toBe(false);
    const redelivered = (await (await fetch(`${daemon.url}/deliver`, { method: "POST", headers: daemon.headers(), body: JSON.stringify({ repo, sessionId: session }) })).json()) as { pins: Pin[] };
    expect(redelivered.pins.map((p) => p.comment)).toEqual(["gjør den blå i stedet"]);
    // Done: the words are what the agent worked from, and stay.
    await patch(pin.id, { status: "fixed" });
    const refused = await patch(pin.id, { comment: "noe annet" });
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { error: string }).error).toBe("not_active");
  });

  it("PUT elements sets a pin's other elements and its picture, and delivers it again to the session that has it (#35)", async () => {
    const repo = tempRepo();
    const daemon = await startDaemon({ resolver: fakeResolver({ [ORIGIN]: repo }) });
    const call = async (method: string, path: string, body?: unknown) =>
      fetch(`${daemon.url}${path}`, { method, headers: daemon.headers(), ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const element = (n: number) => ({ kind: "element", selector: `#b${n}`, tagName: "button", componentChain: ["Card"], rect: { x: 0, y: 0, width: 1, height: 1 } });
    const created = Pin.parse(await (await call("POST", "/pins", pinCreate({ moreElements: [element(2)] }))).json());
    expect(created.moreElements.map((e) => e.selector)).toEqual(["#b2"]);
    expect(created.lazy.hasScreenshot).toBe(false);
    const session = "aaaaaaaa-1111-4111-8111-111111111111";
    await call("POST", `/pins/${created.id}/send`, { to: "session", sessionId: session });
    await call("POST", "/deliver", { repo, sessionId: session });

    const put = await call("PUT", `/pins/${created.id}/elements`, { moreElements: [element(2), element(3)], screenshotPngBase64: TINY_PNG_BASE64 });
    expect(put.status).toBe(200);
    const updated = Pin.parse(await put.json());
    expect(updated).toMatchObject({ delivered: false, deliverTo: session, lazy: { hasScreenshot: true } });
    expect((await call("GET", `/pins/${created.id}/screenshot`)).status).toBe(200);
    expect(readFileSync(join(repo, ".pek", "QUEUE.md"), "utf8")).toContain("– 3 elementer: 1) ");
    // The hook gets what its line needs, and no more.
    const again = (await (await call("POST", "/deliver", { repo, sessionId: session })).json()) as { pins: Pin[] };
    expect(again.pins[0]?.moreElements.map((e) => e.selector)).toEqual(["#b2", "#b3"]);

    // The same list again changes nothing: the session is not told twice.
    const same = Pin.parse(await (await call("PUT", `/pins/${created.id}/elements`, { moreElements: updated.moreElements })).json());
    expect(same).toMatchObject({ delivered: true, updatedAt: again.pins[0]?.updatedAt });

    // Without a picture the old one stays, and says its numbers are the old ones; a new one is right again.
    const single = Pin.parse(await (await call("PUT", `/pins/${created.id}/elements`, { moreElements: [] })).json());
    expect(single).toMatchObject({ moreElements: [], delivered: false, lazy: { hasScreenshot: true, screenshotOutdated: true } });
    const fresh = Pin.parse(await (await call("PUT", `/pins/${created.id}/elements`, { moreElements: [element(4)], screenshotPngBase64: TINY_PNG_BASE64 })).json());
    expect(fresh.lazy.screenshotOutdated).toBeUndefined();

    expect((await call("PUT", `/pins/${created.id}/elements`, { moreElements: Array.from({ length: 10 }, (_, i) => element(i)) })).status).toBe(400);
    expect((await call("PUT", `/pins/${created.id}/elements`, { moreElements: [], screenshotPngBase64: Buffer.from("GIF89a").toString("base64") })).status).toBe(400);
    expect((await call("PUT", `/pins/nope/elements`, { moreElements: [] })).status).toBe(404);
    await call("PATCH", `/pins/${created.id}`, { status: "fixed" });
    expect((await call("PUT", `/pins/${created.id}/elements`, { moreElements: [] })).status).toBe(409);

    // Only a pin on an element takes more: an area, the whole page or selected text does not.
    const area = { kind: "area", viewportRect: { x: 0, y: 0, width: 9, height: 9 }, documentRect: { x: 0, y: 0, width: 9, height: 9 }, elementsInside: [], wholePage: true };
    expect((await call("POST", "/pins", pinCreate({ target: area, moreElements: [element(1)] }))).status).toBe(400);
    const page = Pin.parse(await (await call("POST", "/pins", pinCreate({ target: area }))).json());
    expect((await call("PUT", `/pins/${page.id}/elements`, { moreElements: [element(1)] })).status).toBe(400);
  });

  it("appends messages to the thread", async () => {
    const { daemon } = await setup();
    const pin = await createPin(daemon);
    const response = await fetch(`${daemon.url}/pins/${pin.id}/messages`, {
      method: "POST",
      headers: daemon.headers(),
      body: JSON.stringify({ from: "agent", text: "Hvilken knapp?" }),
    });
    expect(response.status).toBe(201);
    const updated = Pin.parse(await response.json());
    expect(updated.thread).toHaveLength(1);
    expect(updated.thread[0]).toMatchObject({ from: "agent", text: "Hvilken knapp?" });
    const empty = await fetch(`${daemon.url}/pins/${pin.id}/messages`, {
      method: "POST",
      headers: daemon.headers(),
      body: JSON.stringify({ from: "agent", text: "  " }),
    });
    expect(empty.status).toBe(400);
  });

  it("returns 404 for unknown ids and unknown routes", async () => {
    const { daemon } = await setup();
    expect((await fetch(`${daemon.url}/pins/abcdefghij`, { headers: daemon.headers() })).status).toBe(404);
    expect((await fetch(`${daemon.url}/nothing`, { headers: daemon.headers() })).status).toBe(404);
  });
});

describe("POST /deliver (the hook)", () => {
  it("returns active undelivered pins once and marks them delivered", async () => {
    const { repo, daemon } = await setup();
    const a = await createPin(daemon);
    const b = await createPin(daemon, { sendNow: true });
    const fixed = await createPin(daemon);
    await fetch(`${daemon.url}/pins/${fixed.id}`, { method: "PATCH", headers: daemon.headers(), body: JSON.stringify({ status: "fixed" }) });

    const deliver = async () =>
      ((await (await fetch(`${daemon.url}/deliver`, { method: "POST", headers: daemon.headers(), body: JSON.stringify({ repo }) })).json()) as { pins: Pin[] }).pins;
    const first = await deliver();
    expect(first.map((pin) => pin.id)).toEqual([a.id, b.id]);
    expect(first.every((pin) => pin.delivered)).toBe(true);
    expect(await deliver()).toEqual([]);

    const c = await createPin(daemon);
    expect((await deliver()).map((pin) => pin.id)).toEqual([c.id]);
  });

  it("delivers each pin exactly once under concurrent hooks", async () => {
    const { repo, daemon } = await setup();
    await Promise.all(Array.from({ length: 5 }, () => createPin(daemon)));
    const results = await Promise.all(
      Array.from({ length: 4 }, async () =>
        ((await (await fetch(`${daemon.url}/deliver`, { method: "POST", headers: daemon.headers(), body: JSON.stringify({ repo }) })).json()) as { pins: Pin[] }).pins,
      ),
    );
    expect(results.flat().map((pin) => pin.number).sort()).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("disk is the source of truth", () => {
  it("finds pins by id and continues numbering after a restart", async () => {
    const { repo, daemon } = await setup();
    const pin = await createPin(daemon);
    await daemon.close();

    const again = await startDaemon({ resolver: fakeResolver({ [ORIGIN]: repo }), home: daemon.home });
    const fetched = await fetch(`${again.url}/pins/${pin.id}`, { headers: again.headers() });
    expect(fetched.status).toBe(200);
    expect(Pin.parse(await fetched.json()).id).toBe(pin.id);
    expect((await createPin(again)).number).toBe(2);
  });

  it("survives rm -rf .pek while running: no ghosts, no crash", async () => {
    const { repo, daemon } = await setup();
    const pin = await createPin(daemon);
    rmSync(join(repo, ".pek"), { recursive: true, force: true });
    const list = await fetch(`${daemon.url}/pins?repo=${encodeURIComponent(repo)}`, { headers: daemon.headers() });
    expect(await list.json()).toEqual([]);
    expect((await fetch(`${daemon.url}/pins/${pin.id}`, { headers: daemon.headers() })).status).toBe(404);
    expect((await createPin(daemon)).number).toBe(1);
  });

  it("skips pin files that fail validation instead of failing the whole list", async () => {
    const { repo, daemon } = await setup();
    await createPin(daemon);
    writeFileSync(join(repo, ".pek", "pins", "broken.json"), "{ nope");
    writeFileSync(join(repo, ".pek", "pins", "old.json"), JSON.stringify({ schemaVersion: 0 }));
    const list = (await (await fetch(`${daemon.url}/pins?repo=${encodeURIComponent(repo)}`, { headers: daemon.headers() })).json()) as Pin[];
    expect(list).toHaveLength(1);
  });

  it("keeps repos apart", async () => {
    const repoA = tempRepo();
    const repoB = tempRepo();
    const daemon = await startDaemon({ resolver: fakeResolver({ [ORIGIN]: repoA, "http://localhost:4000": repoB }) });
    await createPin(daemon);
    const inB = await createPin(daemon, { page: { ...pinCreate().page, url: "http://localhost:4000/x", origin: "http://localhost:4000" } });
    expect(inB).toMatchObject({ repo: repoB, number: 1 });
    const listA = (await (await fetch(`${daemon.url}/pins?repo=${encodeURIComponent(repoA)}`, { headers: daemon.headers() })).json()) as Pin[];
    expect(listA.map((pin) => pin.repo)).toEqual([repoA]);
  });
});

describe("GET /resolve", () => {
  it("returns the repo for a known origin and null otherwise", async () => {
    const { repo, daemon } = await setup();
    const resolve = async (origin: string) =>
      (await (await fetch(`${daemon.url}/resolve?origin=${encodeURIComponent(origin)}`, { headers: daemon.headers() })).json()) as { repo: string | null };
    expect(await resolve(ORIGIN)).toEqual({ repo });
    expect(await resolve("http://localhost:1")).toEqual({ repo: null });
    expect((await fetch(`${daemon.url}/resolve`, { headers: daemon.headers() })).status).toBe(400);
  });
});
