// Test fixtures: temp git repos and a daemon on a random port with its own PEK_HOME.
// Nothing here touches ~/.pek, port 4747 or the user's repos.
import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Resolver } from "../src/resolve.js";
import { createPekServer, type Launcher } from "../src/server.js";
import type { SessionDirectory } from "../src/sessions.js";
import type { TextEdits } from "../src/text-edit.js";
import { pinAttacher, Picks } from "../src/picks.js";
import { RefStore, type BankLimits } from "../src/refs.js";
import { PinStore } from "../src/store.js";

const cleanups: (() => void | Promise<void>)[] = [];

export async function cleanupAll(): Promise<void> {
  while (cleanups.length) await cleanups.pop()?.();
}

export function tempDir(prefix = "pek-test-"): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

export function tempRepo(): string {
  const dir = tempDir("pek-repo-");
  execFileSync("git", ["init", "-q", dir]);
  return dir;
}

export const ORIGIN = "http://localhost:3000";

/** Maps ORIGIN to the given repo, everything else to null. */
export function fakeResolver(map: Record<string, string>): Resolver {
  return { resolve: async (origin) => map[origin] ?? null };
}

export interface TestDaemon {
  url: string;
  port: number;
  token: string;
  home: string;
  store: PinStore;
  refs: RefStore;
  close(): Promise<void>;
  headers(extra?: Record<string, string>): Record<string, string>;
  env(): Record<string, string>;
}

export async function startDaemon(options: {
  resolver: Resolver;
  home?: string;
  maxBodyBytes?: number;
  sessions?: SessionDirectory;
  launcher?: Launcher;
  textEdits?: TextEdits;
  /** Fake clock for the bank's expiry, and small limits to test the backstop. */
  now?: () => number;
  bankLimits?: BankLimits;
}): Promise<TestDaemon> {
  const home = options.home ?? tempDir("pek-home-");
  const token = "test-token-0123456789";
  // Spawned `pek mcp` / `pek hook` read the token from PEK_HOME like the real ones do.
  writeFileSync(join(home, "token"), `${token}\n`);
  const store = new PinStore(home);
  await store.init();
  const refs = new RefStore(home, () => {}, options.now, options.bankLimits);
  const picks = new Picks(
    refs,
    pinAttacher(store, refs),
    options.now,
  );
  const server = createPekServer({
    store,
    refs,
    picks,
    home,
    resolver: options.resolver,
    token,
    version: "test",
    maxBodyBytes: options.maxBodyBytes,
    sessions: options.sessions,
    launcher: options.launcher,
    textEdits: options.textEdits,
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const port = (server.address() as AddressInfo).port;
  let closed = false;
  const close = () =>
    new Promise<void>((done) => {
      if (closed) return done();
      closed = true;
      server.closeAllConnections();
      server.close(() => done());
    });
  cleanups.push(close);
  return {
    url: `http://127.0.0.1:${port}`,
    port,
    token,
    home,
    store,
    refs,
    close,
    headers: (extra = {}) => ({ "x-pek-token": token, "content-type": "application/json", ...extra }),
    env: () => ({ PEK_HOME: home, PEK_PORT: String(port) }),
  };
}

export function pinCreate(overrides: Record<string, unknown> = {}) {
  return {
    comment: "gjør denne mindre og mer diskret",
    target: {
      kind: "element",
      selector: "button.px-4",
      tagName: "button",
      text: "Priser",
      classes: ["px-4"],
      componentChain: ["RootLayout", "Header", "NavMenu", "NavButton"],
      rect: { x: 10, y: 20, width: 80, height: 32 },
    },
    page: {
      url: `${ORIGIN}/`,
      origin: ORIGIN,
      route: "/",
      viewport: { width: 1280, height: 800, dpr: 2 },
    },
    ...overrides,
  };
}

/** 1×1 transparent PNG. */
export const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
