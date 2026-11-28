// Pin files are data in the repo, possibly committed or copied: their content must never
// decide where the daemon writes.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PinCreate } from "@pek/shared";
import { afterEach, describe, expect, it } from "vitest";
import { MAX_SCREENSHOT_BYTES, PinStore, StoreError } from "../src/store.js";
import { cleanupAll, pinCreate, tempDir, tempRepo, TINY_PNG_BASE64 } from "./helpers.js";

afterEach(cleanupAll);

async function storeWithPin(repo: string) {
  const store = new PinStore(tempDir("pek-home-"));
  await store.init();
  const pin = await store.create(repo, PinCreate.parse(pinCreate()));
  return { store, pin };
}

const readPin = (repo: string, id: string) => JSON.parse(readFileSync(join(repo, ".pek", "pins", `${id}.json`), "utf8"));

describe("PinStore and untrusted pin files", () => {
  it("ignores a committed pin file whose id points outside .pek/pins", async () => {
    const repo = tempRepo();
    const victimDir = tempDir("pek-victim-");
    const { store, pin } = await storeWithPin(repo);
    // A hostile repo ships a pin file whose content claims another id and another repo.
    const forged = { ...readPin(repo, pin.id), id: "../../target", repo: victimDir, number: 2 };
    writeFileSync(join(repo, ".pek", "pins", "evil.json"), JSON.stringify(forged));

    const { pins: delivered } = await store.deliver(repo);
    expect(delivered.map((p) => p.id)).toEqual([pin.id]);
    expect(readdirSync(victimDir)).toEqual([]);
    expect(existsSync(join(repo, "target.json"))).toBe(false);
    expect(readdirSync(join(repo, ".pek", "pins")).sort()).toEqual(["evil.json", `${pin.id}.json`].sort());
  });

  it("treats a moved repo as the pins' home: deliver and update write there, not to the old path", async () => {
    const oldRepo = tempRepo();
    const { pin } = await storeWithPin(oldRepo);
    const newRepo = tempRepo();
    cpSync(join(oldRepo, ".pek"), join(newRepo, ".pek"), { recursive: true });
    const store = new PinStore(tempDir("pek-home-"));
    await store.init();
    const oldFile = readFileSync(join(oldRepo, ".pek", "pins", `${pin.id}.json`), "utf8");

    const [delivered] = (await store.deliver(newRepo)).pins;
    expect(delivered?.repo).toBe(newRepo);
    expect((await store.deliver(newRepo)).pins).toEqual([]);
    const updated = await store.update(pin.id, { status: "fixed", statusNote: "ok" });
    expect(updated.repo).toBe(newRepo);
    expect(readPin(newRepo, pin.id)).toMatchObject({ status: "fixed", delivered: true, repo: newRepo });
    expect(readFileSync(join(oldRepo, ".pek", "pins", `${pin.id}.json`), "utf8")).toBe(oldFile);
  });

  it("refuses to write through a symlinked .pek/", async () => {
    const repo = tempRepo();
    const elsewhere = tempDir("pek-elsewhere-");
    symlinkSync(elsewhere, join(repo, ".pek"));
    const store = new PinStore(tempDir("pek-home-"));
    await expect(store.create(repo, PinCreate.parse(pinCreate()))).rejects.toBeInstanceOf(StoreError);
    expect(await store.list(repo)).toEqual([]);
    await expect(store.deliver(repo)).rejects.toBeInstanceOf(StoreError);
    expect(readdirSync(elsewhere)).toEqual([]);
  });

  it("refuses a symlinked pins/ folder too", async () => {
    const repo = tempRepo();
    const elsewhere = tempDir("pek-elsewhere-");
    mkdirSync(join(repo, ".pek"));
    symlinkSync(elsewhere, join(repo, ".pek", "pins"));
    const store = new PinStore(tempDir("pek-home-"));
    await expect(store.create(repo, PinCreate.parse(pinCreate()))).rejects.toBeInstanceOf(StoreError);
    expect(readdirSync(elsewhere)).toEqual([]);
  });

  it("never serves a symlinked or non-PNG file as a screenshot", async () => {
    const repo = tempRepo();
    const store = new PinStore(tempDir("pek-home-"));
    const pin = await store.create(repo, PinCreate.parse(pinCreate({ screenshotPngBase64: TINY_PNG_BASE64 })));
    expect(await store.screenshot(pin.id)).not.toBeNull();
    const shot = join(repo, ".pek", "shots", `${pin.id}.png`);
    const secret = join(tempDir("pek-secret-"), "id_rsa");
    writeFileSync(secret, "-----BEGIN OPENSSH PRIVATE KEY-----");
    rmSync(shot);
    symlinkSync(secret, shot);
    expect(await store.screenshot(pin.id)).toBeNull();
    rmSync(shot);
    writeFileSync(shot, "not a png");
    expect(await store.screenshot(pin.id)).toBeNull();
  });

  it("saves the pin without the image when the screenshot is too large", async () => {
    const repo = tempRepo();
    const store = new PinStore(tempDir("pek-home-"));
    const png = Buffer.concat([Buffer.from(TINY_PNG_BASE64, "base64"), Buffer.alloc(MAX_SCREENSHOT_BYTES)]);
    const pin = await store.create(repo, PinCreate.parse(pinCreate({ screenshotPngBase64: png.toString("base64") })));
    expect(pin.lazy.hasScreenshot).toBe(false);
    expect(existsSync(join(repo, ".pek", "shots"))).toBe(false);
  });
});
