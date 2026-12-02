// The reference bank (plan §7.11): capture, expiry, keep, backstop, suggestions and copies on pins.
import { BANK, BankReference, Pin } from "@pek/shared";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { BankLimits } from "../src/refs.js";
import { cleanupAll, fakeResolver, ORIGIN, pinCreate, startDaemon, tempDir, tempRepo, TINY_PNG_BASE64, type TestDaemon } from "./helpers.js";

afterEach(cleanupAll);

const DAY = 86_400_000;

async function setup(options: { bankLimits?: BankLimits } = {}) {
  const repo = tempRepo();
  let clock = Date.parse("2026-11-01T12:00:00.000Z");
  const daemon = await startDaemon({ resolver: fakeResolver({ [ORIGIN]: repo }), now: () => clock, ...options });
  const call = async (method: string, path: string, body?: unknown) =>
    fetch(`${daemon.url}${path}`, { method, headers: daemon.headers(), ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const capture = async (overrides: Record<string, unknown> = {}) => {
    const response = await call("POST", "/refs", {
      url: "https://example.com/pricing",
      title: "Pricing",
      selector: "a.cta",
      text: "Start free trial",
      tokens: { colors: ["rgb(94, 106, 210)"], radii: ["8px"] },
      outerHTML: '<a class="cta">Start free trial</a>',
      imagePngBase64: TINY_PNG_BASE64,
      thumbPngBase64: TINY_PNG_BASE64,
      ...overrides,
    });
    expect(response.status).toBe(201);
    return BankReference.parse(await response.json());
  };
  const list = async (query = "") => ((await (await call("GET", `/refs${query}`)).json()) as BankReference[]).map((ref) => ref.id);
  return { repo, daemon, call, capture, list, advance: (ms: number) => (clock += ms) };
}

const refsDir = (daemon: TestDaemon) => join(daemon.home, "refs");

describe("capture and read", () => {
  it("stores a capture with its images, and lists it newest-used first", async () => {
    const { daemon, call, capture, list, advance } = await setup();
    const first = await capture({ note: "liker knappen" });
    advance(1000);
    const second = await capture({ url: "https://example.org/" });
    expect(first).toMatchObject({ state: "saved", keep: false, hasImage: true, hasThumb: true, hasFilmstrip: false, note: "liker knappen" });
    expect(first.id).toMatch(/^r_[0-9A-Za-z]{10}$/);
    expect(await list()).toEqual([second.id, first.id]);
    expect(readdirSync(refsDir(daemon)).sort()).toEqual([`${first.id}.json`, `${first.id}.png`, `${first.id}.thumb.png`, `${second.id}.json`, `${second.id}.png`, `${second.id}.thumb.png`].sort());
    const image = await call("GET", `/refs/${first.id}/image?variant=thumb`);
    expect(image.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await image.arrayBuffer()).toString("base64")).toBe(TINY_PNG_BASE64);
    expect((await call("GET", `/refs/${first.id}/image?variant=filmstrip`)).status).toBe(404);
    expect((await call("GET", `/refs/${first.id}/image?variant=../../x`)).status).toBe(400);
  });

  it("refuses images that are not PNGs and drops oversized ones", async () => {
    const { call, capture } = await setup();
    const bad = await call("POST", "/refs", { url: "https://a.test/", imagePngBase64: Buffer.from("GIF89a").toString("base64") });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ error: "bad_image" });
    const huge = Buffer.concat([Buffer.from(TINY_PNG_BASE64, "base64"), Buffer.alloc(600 * 1024)]).toString("base64");
    const ref = await capture({ thumbPngBase64: huge });
    expect(ref).toMatchObject({ hasImage: true, hasThumb: false });
  });

  it("searches notes, descriptions, tags and the site, and filters by tag", async () => {
    const { call, capture, list } = await setup();
    const a = await capture({ note: "luftig prisboks", tags: ["pris"] });
    const b = await capture({ url: "https://example.org/", note: "mørk header" });
    await call("PATCH", `/refs/${b.id}`, { description: "Mørk glass-header med lilla aksent", agentTags: ["glass"] });
    expect(await list("?q=prisboks")).toEqual([a.id]);
    expect(await list("?q=glass+lilla")).toEqual([b.id]);
    expect(await list("?q=example.org")).toEqual([b.id]);
    expect(await list("?tag=pris")).toEqual([a.id]);
    expect(await list("?tag=GLASS")).toEqual([b.id]);
    expect(await list("?limit=1")).toHaveLength(1);
  });

  it("validates ids and bodies at the boundary", async () => {
    const { call } = await setup();
    expect((await call("GET", "/refs/..%2Fetc")).status).toBe(400);
    expect((await call("GET", "/refs/r_unknown")).status).toBe(404);
    expect((await call("POST", "/refs", { url: "javascript:alert(1)" })).status).toBe(400);
    expect((await call("POST", "/refs", { url: "https://a.test/", note: "x".repeat(501) })).status).toBe(400);
    expect((await call("PATCH", "/refs/r_unknown", { keep: true })).status).toBe(404);
  });
});

describe("expiry and the backstop (the bank must not grow forever)", () => {
  it("a reference unused for 60 days expires and its files are deleted; use starts the clock again", async () => {
    const { daemon, call, capture, list, advance } = await setup();
    const unused = await capture();
    const used = await capture({ url: "https://example.org/" });
    advance(50 * DAY);
    expect(((await (await call("PATCH", `/refs/${used.id}`, { used: true })).json()) as { lastUsedAt: string }).lastUsedAt).toBe(new Date(Date.parse("2026-11-01T12:00:00.000Z") + 50 * DAY).toISOString());
    advance(10 * DAY + 1);
    expect(await list()).toEqual([used.id]);
    expect(readdirSync(refsDir(daemon)).some((name) => name.startsWith(unused.id))).toBe(false);
    expect((await call("GET", `/refs/${unused.id}`)).status).toBe(404);
    advance(BANK.expiryDays * DAY);
    expect(await list()).toEqual([]);
  });

  it("keep stops expiry, and editing counts as use", async () => {
    const { call, capture, list, advance } = await setup();
    const kept = await capture();
    await call("PATCH", `/refs/${kept.id}`, { keep: true });
    advance(400 * DAY);
    expect(await list()).toEqual([kept.id]);
  });

  it("past the item cap, the oldest unused (not kept) reference gives way", async () => {
    const { call, capture, list, advance } = await setup({ bankLimits: { maxItems: 3, maxBytes: BANK.maxBytes, maxSuggestions: 5 } });
    const a = await capture();
    advance(1000);
    const b = await capture();
    advance(1000);
    const c = await capture();
    await call("PATCH", `/refs/${a.id}`, { keep: true }); // oldest, but kept
    advance(1000);
    const d = await capture();
    expect((await list()).sort()).toEqual([a.id, c.id, d.id].sort());
    expect((await call("GET", `/refs/${b.id}`)).status).toBe(404);
  });

  it("past the size cap, references give way too", async () => {
    // ~6 kB image + the 8 kB the store reserves per capture: the first fits in 20 kB, the second does not beside it.
    const { capture, list } = await setup({ bankLimits: { maxItems: 100, maxBytes: 20 * 1024, maxSuggestions: 5 } });
    const big = Buffer.concat([Buffer.from(TINY_PNG_BASE64, "base64"), Buffer.alloc(6 * 1024)]).toString("base64");
    const a = await capture({ imagePngBase64: big });
    const b = await capture({ imagePngBase64: big });
    expect(await list()).toEqual([b.id]);
    expect(a.id).not.toBe(b.id);
  });

  it("says bank_full when everything left is kept, and saves nothing", async () => {
    const { daemon, call, capture } = await setup({ bankLimits: { maxItems: 2, maxBytes: BANK.maxBytes, maxSuggestions: 5 } });
    for (const ref of [await capture(), await capture()]) await call("PATCH", `/refs/${ref.id}`, { keep: true });
    const full = await call("POST", "/refs", { url: "https://a.test/", imagePngBase64: TINY_PNG_BASE64 });
    expect(full.status).toBe(409);
    expect(await full.json()).toMatchObject({ error: "bank_full" });
    expect(readdirSync(refsDir(daemon)).filter((name) => name.endsWith(".json"))).toHaveLength(2);
  });
});

describe("suggestions from the agent", () => {
  it("stores only an address and a reason, dedupes, caps, expires after 14 days and can be accepted", async () => {
    const { call, list, advance } = await setup({ bankLimits: { maxItems: 100, maxBytes: BANK.maxBytes, maxSuggestions: 2 } });
    const suggest = async (url: string) => BankReference.parse(await (await call("POST", "/refs/suggestions", { url, why: "ligner det du har lagret" })).json());
    const a = await suggest("https://a.test/");
    expect(a).toMatchObject({ state: "suggested", hasImage: false, suggestedWhy: "ligner det du har lagret" });
    expect((await suggest("https://a.test/")).id).toBe(a.id);
    advance(1000);
    const b = await suggest("https://b.test/");
    advance(1000);
    const c = await suggest("https://c.test/");
    expect((await list("?state=suggested")).sort()).toEqual([b.id, c.id].sort());
    const accepted = BankReference.parse(await (await call("PATCH", `/refs/${b.id}`, { state: "saved" })).json());
    expect(accepted.state).toBe("saved");
    advance(BANK.suggestionExpiryDays * DAY + 1);
    expect(await list()).toEqual([b.id]); // c expired as a suggestion, b now has 60 days
    expect((await call("POST", "/refs/suggestions", { url: "https://a.test/", why: "" })).status).toBe(400);
  });

  it("keeps the agent's poster: title, colours and font; a colour that is not #rrggbb is refused (#32)", async () => {
    const { call } = await setup();
    const suggest = (body: Record<string, unknown>) => call("POST", "/refs/suggestions", { url: "https://a.test/", why: "luftig", ...body });
    const ref = BankReference.parse(await (await suggest({ title: "Luftige kort", palette: ["#F4F1EA", "#1A1A1A"], font: "Inter" })).json());
    expect(ref.poster).toEqual({ title: "Luftige kort", palette: ["#f4f1ea", "#1a1a1a"], font: "Inter" });
    expect((await suggest({ palette: ["red"] })).status).toBe(400);
    expect((await suggest({ palette: ["#000000;background:url(https://x.test/)"] })).status).toBe(400);
    // Suggested again with a closer look: the same suggestion, with the newest poster.
    const again = BankReference.parse(await (await suggest({ why: "enda mer luftig", title: "Rolige kort" })).json());
    expect(again).toMatchObject({ id: ref.id, suggestedWhy: "enda mer luftig", poster: { title: "Rolige kort" } });
    const none = BankReference.parse(await (await call("POST", "/refs/suggestions", { url: "https://b.test/", why: "fin" })).json());
    expect(none.poster).toBeUndefined();
  });
});

describe("references on pins (copies, so the bank can clean up without breaking a pin)", () => {
  it("POST /pins with bank ids copies each reference and its image into the pin", async () => {
    const { repo, daemon, call, capture } = await setup();
    const ref = await capture({ note: "som denne" });
    const response = await call("POST", "/pins", pinCreate({ comment: "gjør knappen som denne", references: [{ bankId: ref.id }, { bankId: "r_gone" }] }));
    expect(response.status).toBe(201);
    const pin = Pin.parse(await response.json());
    expect(pin.references).toHaveLength(1); // the unknown one is skipped, the pin is still saved
    expect(pin.references[0]).toMatchObject({ bankId: ref.id, url: "https://example.com/pricing", note: "som denne", screenshotFile: `shots/${pin.id}.ref1.png` });
    expect(existsSync(join(repo, ".pek", "shots", `${pin.id}.ref1.png`))).toBe(true);
    const used = BankReference.parse(await (await call("GET", `/refs/${ref.id}`)).json());
    expect(used.repos).toEqual([repo]);
    // Deleting it from the bank leaves the pin's copy and image alone.
    expect((await call("DELETE", `/refs/${ref.id}`)).status).toBe(200);
    const image = await call("GET", `/pins/${pin.id}/screenshot?reference=1`);
    expect(image.status).toBe(200);
    expect((await call("GET", `/pins/${pin.id}/screenshot?reference=2`)).status).toBe(404);
    expect((await call("GET", `/pins/${pin.id}/screenshot?reference=../1`)).status).toBe(400);
    expect(Pin.parse(await (await call("GET", `/pins/${pin.id}`)).json()).references[0]?.bankId).toBe(ref.id);
    void daemon;
  });

  it("a text reference keeps its kind and typography on the pin's copy (plan §7.12)", async () => {
    const { call, capture } = await setup();
    const typography = { fontFamily: "Syne", fontSize: "48px", lineHeight: "normal", letterSpacing: "normal" };
    const ref = await capture({ kind: "text", text: "Vis agenten din hva du mener.", typography });
    const pin = Pin.parse(await (await call("POST", "/pins", pinCreate({ references: [{ bankId: ref.id }] }))).json());
    expect(pin.references[0]).toMatchObject({ kind: "text", text: "Vis agenten din hva du mener.", typography });
  });

  it("ranks references used in a repo first when the repo is given", async () => {
    const { repo, call, capture, list, advance } = await setup();
    const used = await capture();
    await call("POST", "/pins", pinCreate({ references: [{ bankId: used.id }] }));
    advance(1000);
    const newer = await capture();
    expect(await list()).toEqual([newer.id, used.id]);
    expect(await list(`?repo=${encodeURIComponent(repo)}`)).toEqual([used.id, newer.id]);
  });

  it("POST /pins/:id/references adds one to a saved pin, up to the limit; a suggestion cannot be attached", async () => {
    const { call, capture } = await setup();
    const pin = Pin.parse(await (await call("POST", "/pins", pinCreate())).json());
    const ref = await capture();
    const added = Pin.parse(await (await call("POST", `/pins/${pin.id}/references`, { bankId: ref.id })).json());
    expect(added.references.map((r) => r.bankId)).toEqual([ref.id]);
    for (let i = 1; i < 10; i++) expect((await call("POST", `/pins/${pin.id}/references`, { bankId: (await capture()).id })).status).toBe(200);
    const eleventh = await call("POST", `/pins/${pin.id}/references`, { bankId: (await capture()).id });
    expect(eleventh.status).toBe(409);
    expect(await eleventh.json()).toMatchObject({ error: "too_many_references" });
    const suggestion = BankReference.parse(await (await call("POST", "/refs/suggestions", { url: "https://a.test/", why: "fin" })).json());
    const other = Pin.parse(await (await call("POST", "/pins", pinCreate())).json());
    expect((await call("POST", `/pins/${other.id}/references`, { bankId: suggestion.id })).status).toBe(404);
    expect((await call("POST", `/pins/${other.id}/references`, { bankId: "../x" })).status).toBe(400);
  });

  it("a reference added from the browser to a pin a session already has is delivered there again (#31)", async () => {
    const { call, capture, repo } = await setup();
    const session = "3f0c0a3e-3c55-4f3c-9d3a-2a2f2c9a1b11";
    const pin = Pin.parse(await (await call("POST", "/pins", pinCreate())).json());
    await call("POST", `/pins/${pin.id}/send`, { to: "session", sessionId: session });
    const first = (await (await call("POST", "/deliver", { repo, sessionId: session })).json()) as { pins: Pin[] };
    expect(first.pins.map((p) => p.id)).toEqual([pin.id]);
    const added = Pin.parse(await (await call("POST", `/pins/${pin.id}/references`, { bankId: (await capture()).id })).json());
    expect(added.delivered).toBe(false);
    const again = (await (await call("POST", "/deliver", { repo, sessionId: session })).json()) as { pins: { id: string }[] };
    expect(again.pins.map((p) => p.id)).toEqual([pin.id]);
    // A pin in the queue (sent nowhere) is simply in the queue still.
    const queued = Pin.parse(await (await call("POST", "/pins", pinCreate())).json());
    expect(Pin.parse(await (await call("POST", `/pins/${queued.id}/references`, { bankId: (await capture()).id })).json()).delivered).toBe(false);
  });
});

describe("several pictures in one reference (#35)", () => {
  const item = (overrides: Record<string, unknown> = {}) => ({ selector: "a.two", text: "Plan 2", size: { width: 10, height: 20 }, imagePngBase64: TINY_PNG_BASE64, ...overrides });
  const pictures = async (call: (method: string, path: string) => Promise<Response>, path: (n: number) => string) =>
    Promise.all([1, 2, 3, 4].map(async (n) => (await call("GET", path(n))).status));

  it("keeps them as one reference, serves each picture, and deletes them all with it", async () => {
    const { daemon, call, capture } = await setup();
    const ref = await capture({ items: [item(), item({ selector: "a.three", imagePngBase64: undefined }), item({ selector: "a.four" })] });
    expect(ref.items.map((i) => [i.selector, i.hasImage])).toEqual([["a.two", true], ["a.three", false], ["a.four", true]]);
    expect(await pictures(call, (n) => `/refs/${ref.id}/image?item=${n}`)).toEqual([200, 200, 404, 200]);
    for (const bad of ["0", "7", "-1", "x", "1.5"]) expect((await call("GET", `/refs/${ref.id}/image?item=${bad}`)).status, bad).toBe(400);
    expect(readdirSync(refsDir(daemon)).filter((name) => name.includes(".i")).sort()).toEqual([`${ref.id}.i2.png`, `${ref.id}.i4.png`]);
    // The sweep (every list) takes pictures without a reference, never one that has it.
    await call("GET", "/refs");
    expect(existsSync(join(refsDir(daemon), `${ref.id}.i4.png`))).toBe(true);
    await call("DELETE", `/refs/${ref.id}`);
    expect(readdirSync(refsDir(daemon))).toEqual([]);
  });

  it("counts every picture against the bank's size", async () => {
    const big = Buffer.concat([Buffer.from(TINY_PNG_BASE64, "base64"), Buffer.alloc(100 * 1024)]).toString("base64");
    const { capture, list, advance } = await setup({ bankLimits: { maxItems: 100, maxBytes: 380 * 1024, maxSuggestions: 20 } });
    const several = await capture({ items: [item({ imagePngBase64: big }), item({ imagePngBase64: big })] });
    advance(1000);
    const next = await capture({ imagePngBase64: big });
    expect(await list()).toEqual([next.id, several.id]);
    advance(1000);
    const last = await capture({ imagePngBase64: big });
    expect(await list()).toEqual([last.id, next.id]); // the one with the pictures was the oldest, and its 200 KB went
    advance(1000);
    // The pictures of the one coming in count too: 300 KB of them leave no room for either of the others.
    const heavy = await capture({ items: [item({ imagePngBase64: big }), item({ imagePngBase64: big }), item({ imagePngBase64: big })] });
    expect(await list()).toEqual([heavy.id]);
  });

  it("copies all of them to a pin, so the bank can let the reference go", async () => {
    const { repo, call, capture } = await setup();
    const ref = await capture({ items: [item(), item({ imagePngBase64: undefined })] });
    const pin = Pin.parse(await (await call("POST", "/pins", pinCreate({ references: [{ bankId: ref.id }] }))).json());
    await call("DELETE", `/refs/${ref.id}`);
    expect(pin.references[0]?.items).toMatchObject([{ selector: "a.two", text: "Plan 2", screenshotFile: `shots/${pin.id}.ref1.i2.png` }, { selector: "a.two" }]);
    expect(pin.references[0]?.items[1]?.screenshotFile).toBeUndefined();
    expect(await pictures(call, (n) => `/pins/${pin.id}/screenshot?reference=1&item=${n}`)).toEqual([200, 200, 404, 404]);
    expect(existsSync(join(repo, ".pek", "shots", `${pin.id}.ref1.i2.png`))).toBe(true);
    // A committed symlink in its place is not a picture.
    rmSync(join(repo, ".pek", "shots", `${pin.id}.ref1.i2.png`));
    symlinkSync("/etc/hosts", join(repo, ".pek", "shots", `${pin.id}.ref1.i2.png`));
    expect((await call("GET", `/pins/${pin.id}/screenshot?reference=1&item=2`)).status).toBe(404);
  });

  it("refuses more than five extra, long HTML, pictures that are not PNGs, and extras on a text reference", async () => {
    const { call } = await setup();
    const post = (body: Record<string, unknown>) => call("POST", "/refs", { url: "https://a.test/", ...body });
    expect((await post({ items: Array.from({ length: 6 }, () => item()) })).status).toBe(400);
    expect((await post({ items: [item({ outerHTML: "x".repeat(1501) })] })).status).toBe(400);
    expect((await post({ items: [item({ imagePngBase64: Buffer.from("GIF89a").toString("base64") })] })).status).toBe(400);
    expect((await post({ kind: "text", items: [item()] })).status).toBe(400);
    expect((await post({ items: Array.from({ length: 5 }, () => item()) })).status).toBe(201);
  });
});

describe("untrusted files in the bank", () => {
  it("skips a file whose id does not match its name, and never serves a symlinked image", async () => {
    const { daemon, call, capture, list } = await setup();
    const ref = await capture();
    const dir = refsDir(daemon);
    writeFileSync(join(dir, "r_other.json"), readFileSync(join(dir, `${ref.id}.json`)));
    expect(await list()).toEqual([ref.id]);
    const secret = join(tempDir(), "secret.png");
    writeFileSync(secret, Buffer.from(TINY_PNG_BASE64, "base64"));
    rmSync(join(dir, `${ref.id}.png`));
    symlinkSync(secret, join(dir, `${ref.id}.png`));
    expect((await call("GET", `/refs/${ref.id}/image`)).status).toBe(404);
  });

  it("refuses to use a symlinked refs folder", async () => {
    const home = tempDir("pek-home-");
    const elsewhere = tempDir();
    mkdirSync(join(home, "x"));
    symlinkSync(elsewhere, join(home, "refs"));
    const daemon = await startDaemon({ resolver: fakeResolver({}), home });
    const response = await fetch(`${daemon.url}/refs`, { headers: daemon.headers() });
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ error: "bad_home" });
    expect(readdirSync(elsewhere)).toEqual([]);
  });
});

describe("picks (plan §7.11): the agent asks, the user picks in the library", () => {
  it("shows only references that are in the bank, records picked and passed, and attaches the picked to the pin", async () => {
    const { repo, call, capture } = await setup();
    const a = await capture({ note: "a" });
    const b = await capture({ note: "b" });
    const c = await capture({ note: "c" });
    const pin = Pin.parse(await (await call("POST", "/pins", pinCreate({ comment: "gjør kortet som en av disse" }))).json());
    const created = await call("POST", "/picks", { repo, question: "Hvilken?", candidates: [a.id, b.id, c.id, "r_gone", a.id], pinId: pin.id });
    expect(created.status).toBe(201);
    const pick = (await created.json()) as { id: string; candidates: string[]; status: string };
    expect(pick).toMatchObject({ status: "open", candidates: [a.id, b.id, c.id] });
    expect(((await (await call("GET", `/picks?repo=${encodeURIComponent(repo)}`)).json()) as { id: string }[]).map((p) => p.id)).toEqual([pick.id]);
    expect((await call("POST", `/picks/${pick.id}/answer`, { picked: ["r_other"] })).status).toBe(400);
    const answered = (await (await call("POST", `/picks/${pick.id}/answer`, { picked: [b.id] })).json()) as { status: string; picked: string[]; passed: string[] };
    expect(answered).toMatchObject({ status: "answered", picked: [b.id], passed: [a.id, c.id] });
    expect((await call("POST", `/picks/${pick.id}/answer`, { picked: [a.id] })).status).toBe(409);
    expect((await (await call("GET", "/picks")).json()) as unknown[]).toEqual([]);
    const refs = (await (await call("GET", "/refs")).json()) as BankReference[];
    const byId = Object.fromEntries(refs.map((ref) => [ref.id, ref]));
    expect([byId[a.id]?.passedCount, byId[b.id]?.pickedCount, byId[c.id]?.passedCount]).toEqual([1, 1, 1]);
    expect(Pin.parse(await (await call("GET", `/pins/${pin.id}`)).json()).references.map((ref) => ref.bankId)).toEqual([b.id]);
  });

  it("refuses a pick with nothing to show, from another repo or with a bad id", async () => {
    const { repo, call } = await setup();
    expect((await call("POST", "/picks", { repo, question: "Hvilken?", candidates: ["r_gone"] })).status).toBe(422);
    expect((await call("POST", "/picks", { repo: "/not/a/repo", question: "Hvilken?", candidates: ["r_x"] })).status).toBe(400);
    expect((await call("GET", "/picks/..%2Fx")).status).toBe(400);
    expect((await call("GET", "/picks/p_unknown")).status).toBe(404);
  });

  it("forgets an unanswered pick after an hour", async () => {
    const { repo, call, capture, advance } = await setup();
    const a = await capture();
    const pick = (await (await call("POST", "/picks", { repo, question: "Hvilken?", candidates: [a.id] })).json()) as { id: string };
    advance(61 * 60 * 1000);
    expect((await call("GET", `/picks/${pick.id}`)).status).toBe(404);
  });
});

describe("taste.md and suggestions", () => {
  it("reads and writes the taste profile, capped", async () => {
    const { daemon, call } = await setup();
    expect(await (await call("GET", "/taste")).json()).toEqual({ markdown: "", updatedAt: null });
    const saved = (await (await call("PUT", "/taste", { markdown: "Liker: luft, store radier." })).json()) as { markdown: string; updatedAt: string };
    expect(saved.markdown).toBe("Liker: luft, store radier.");
    expect(readFileSync(join(daemon.home, "taste.md"), "utf8")).toBe("Liker: luft, store radier.");
    expect((await call("PUT", "/taste", { markdown: "x".repeat(BANK.taste + 1) })).status).toBe(400);
  });

  it("a capture from a suggested page fulfils the suggestion", async () => {
    const { call, capture, list } = await setup();
    const suggestion = BankReference.parse(await (await call("POST", "/refs/suggestions", { url: "https://example.com/pricing#top", why: "ligner" })).json());
    expect(await list("?state=suggested")).toEqual([suggestion.id]);
    await capture({ url: "https://example.com/pricing/" });
    expect(await list("?state=suggested")).toEqual([]);
  });
});

describe("review fixes (29.11)", () => {
  it("A1: when even all unkept references would not make room, nothing is deleted (bank_full)", async () => {
    const big = Buffer.concat([Buffer.from(TINY_PNG_BASE64, "base64"), Buffer.alloc(10 * 1024)]).toString("base64");
    const { daemon, call, capture } = await setup({ bankLimits: { maxItems: 100, maxBytes: 40 * 1024, maxSuggestions: 5 } });
    const kept = await capture({ imagePngBase64: big });
    await call("PATCH", `/refs/${kept.id}`, { keep: true });
    const unkept = await capture({ note: "small" });
    const before = readdirSync(refsDir(daemon)).sort();
    const huge = Buffer.concat([Buffer.from(TINY_PNG_BASE64, "base64"), Buffer.alloc(30 * 1024)]).toString("base64");
    const full = await call("POST", "/refs", { url: "https://example.com/", imagePngBase64: huge });
    expect(full.status).toBe(409);
    expect(readdirSync(refsDir(daemon)).sort()).toEqual(before);
    expect((await call("GET", `/refs/${unkept.id}`)).status).toBe(200);
  });

  it("B7: accepting a suggestion has to fit, and starts its clock", async () => {
    const { call, capture, list, advance } = await setup({ bankLimits: { maxItems: 2, maxBytes: BANK.maxBytes, maxSuggestions: 5 } });
    const suggestion = BankReference.parse(await (await call("POST", "/refs/suggestions", { url: "https://example.org/", why: "fin" })).json());
    const a = await capture();
    advance(1000);
    const b = await capture();
    advance(5 * DAY);
    const accepted = BankReference.parse(await (await call("PATCH", `/refs/${suggestion.id}`, { state: "saved" })).json());
    expect(accepted.state).toBe("saved");
    expect(Date.parse(accepted.lastUsedAt)).toBe(Date.parse(accepted.capturedAt));
    expect(Date.parse(accepted.lastUsedAt)).toBeGreaterThan(Date.parse(b.lastUsedAt));
    expect((await list()).sort()).toEqual([b.id, suggestion.id].sort()); // a, the oldest, made room
    for (const id of [b.id, suggestion.id]) await call("PATCH", `/refs/${id}`, { keep: true });
    const other = BankReference.parse(await (await call("POST", "/refs/suggestions", { url: "https://example.net/", why: "fin" })).json());
    expect((await call("PATCH", `/refs/${other.id}`, { state: "saved" })).status).toBe(409);
    void a;
  });

  it("C: orphaned pictures and stale temp files are cleaned; a fresh temp file is left", async () => {
    const { daemon, capture, list } = await setup();
    await capture();
    const dir = refsDir(daemon);
    writeFileSync(join(dir, "r_gone.png"), Buffer.from(TINY_PNG_BASE64, "base64"));
    writeFileSync(join(dir, "r_x.json.123.abcd.tmp"), "half");
    writeFileSync(join(dir, "r_y.json.123.ef01.tmp"), "half");
    utimesSync(join(dir, "r_y.json.123.ef01.tmp"), new Date(Date.now() - 2 * 3_600_000), new Date(Date.now() - 2 * 3_600_000));
    await list();
    expect(existsSync(join(dir, "r_gone.png"))).toBe(false);
    expect(existsSync(join(dir, "r_y.json.123.ef01.tmp"))).toBe(false);
    expect(existsSync(join(dir, "r_x.json.123.abcd.tmp"))).toBe(true);
  });

  it("A2: where it was captured travels with the copy on a pin; the same bank id goes on a pin once", async () => {
    const { call, capture } = await setup();
    const ref = await capture({ capturedOn: "other", note: "kanskje sidens ord" });
    const pin = Pin.parse(await (await call("POST", "/pins", pinCreate({ references: [{ bankId: ref.id }, { bankId: ref.id }] }))).json());
    expect(pin.references).toHaveLength(1);
    expect(pin.references[0]?.capturedOn).toBe("other");
    const again = Pin.parse(await (await call("POST", `/pins/${pin.id}/references`, { bankId: ref.id })).json());
    expect(again.references).toHaveLength(1);
  });

  it("B8: /deliver hands the hook slim pins: no page content from references or lazy data", async () => {
    const { repo, call, capture } = await setup();
    const ref = await capture({ outerHTML: "<b>" + "x".repeat(3000) + "</b>", computedStyles: { color: "red" } });
    await call("POST", "/pins", pinCreate({ references: [{ bankId: ref.id }], lazy: { outerHTML: "<p>lazy</p>", computedStyles: { color: "blue" } } }));
    const body = (await (await call("POST", "/deliver", { repo, sessionId: "aaaaaaaa-1111-4111-8111-111111111111" })).json()) as { waiting: { id: string }[] };
    expect(body.waiting).toHaveLength(1);
    const pinId = body.waiting[0]?.id ?? "";
    await call("POST", `/pins/${pinId}/send`, { to: "session", sessionId: "aaaaaaaa-1111-4111-8111-111111111111" });
    const sent = (await (await call("POST", "/deliver", { repo, sessionId: "aaaaaaaa-1111-4111-8111-111111111111" })).json()) as { pins: Pin[] };
    const raw = JSON.stringify(sent.pins);
    expect(sent.pins).toHaveLength(1);
    expect(raw).not.toContain("xxxx");
    expect(raw).not.toContain("lazy</p>");
    expect(sent.pins[0]?.references[0]).toEqual({ url: "https://example.com/pricing", kind: "element", tags: [], items: [], bankId: ref.id });
  });

  it("B4: a pick from a session in a linked worktree shows on the main checkout's dev page", async () => {
    const { repo, call, capture } = await setup();
    execFileSync("git", ["-C", repo, "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "init"]);
    const worktree = join(tempDir("pek-wt-"), "wt");
    execFileSync("git", ["-C", repo, "worktree", "add", "-q", worktree]);
    const a = await capture();
    const pick = (await (await call("POST", "/picks", { repo: worktree, question: "Hvilken?", candidates: [a.id] })).json()) as { id: string };
    const open = (await (await call("GET", `/picks?repo=${encodeURIComponent(repo)}`)).json()) as { id: string }[];
    expect(open.map((p) => p.id)).toEqual([pick.id]);
  });

  it("B5: a pick on a full pin says what did not go on it; a double answer gets 409 and attaches nothing twice", async () => {
    const { repo, call, capture } = await setup();
    const refs = [];
    for (let i = 0; i < 11; i++) refs.push(await capture({ note: `r${i}` }));
    const pin = Pin.parse(await (await call("POST", "/pins", pinCreate({ references: refs.slice(0, 10).map((ref) => ({ bankId: ref.id })) }))).json());
    expect(pin.references).toHaveLength(10);
    const last = refs[10];
    if (!last) throw new Error("no ref");
    const pick = (await (await call("POST", "/picks", { repo, question: "Hvilken?", candidates: [last.id], pinId: pin.id })).json()) as { id: string };
    const [first, second] = await Promise.all([
      call("POST", `/picks/${pick.id}/answer`, { picked: [last.id] }),
      call("POST", `/picks/${pick.id}/answer`, { picked: [last.id] }),
    ]);
    expect([first.status, second.status].sort()).toEqual([200, 409]);
    const answered = (await (await call("GET", `/picks/${pick.id}`)).json()) as { attached: string[]; attachError?: string };
    expect(answered.attached).toEqual([]);
    expect(answered.attachError).toContain("10 referanser");
  });
});
