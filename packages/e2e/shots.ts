// Before/after pictures and timings for Pek's UI. Not a test: it waits for the UI it photographs and
// measures, but it judges nothing (that is run.ts). Run it on two builds and compare the folders.
//
//   pnpm -r build && pnpm --filter extension build:e2e
//   node --disable-warning=ExperimentalWarning packages/e2e/shots.ts <out-dir>
//
// Isolated like run.ts: temp PEK_HOME, daemon on 4795, playground on 3110 (or your running dev server),
// a stub `claude`, Chrome for Testing headless. Your ~/.pek, ~/.claude and port 4747 are untouched.
import type { Pin } from "@pek/shared";
import { execFileSync, spawn, spawnSync, type ChildProcess } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type BrowserContext, type CDPSession, type Locator, type Page, type Worker } from "playwright-core";
import { findChrome } from "./chrome.ts";
import { runningPlayground } from "./playground.ts";

declare const chrome: {
  storage: { local: { set(items: Record<string, unknown>): Promise<void> } };
  tabs: { query(info: { url?: string }): Promise<{ id?: number }[]>; sendMessage(tabId: number, message: unknown): Promise<unknown> };
};

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = resolve(process.argv[2] ?? join(tmpdir(), "pek-shots"));
const CLI = join(ROOT, "packages/daemon/dist/cli.js");
const EXT = join(ROOT, "packages/extension/.output/chrome-mv3-e2e");
const BUILD = join(ROOT, "packages/extension/.output/chrome-mv3");
const PLAYGROUND = join(ROOT, "examples/playground");
const DAEMON_PORT = 4795;
const RUNNING = runningPlayground(PLAYGROUND);
const APP = RUNNING ?? "http://localhost:3110";
const IDLE_MS = 10_000;

mkdirSync(OUT, { recursive: true });
const cleanups: (() => unknown)[] = [];
const metrics: Record<string, unknown> = { at: new Date().toISOString(), commit: git("rev-parse", "--short", "HEAD") };
const shots: string[] = [];

function git(...args: string[]): string {
  return execFileSync("git", ["-C", ROOT, ...args], { encoding: "utf8" }).trim();
}

function tempDir(prefix: string): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function waitFor<T>(what: string, probe: () => Promise<T | null | undefined | false> | T | null | undefined | false, timeoutMs = 8000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      const value = await probe();
      if (value) return value;
    } catch {
      // keep trying until the deadline
    }
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

async function isUp(url: string): Promise<boolean> {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(1500) })).status < 500;
  } catch {
    return false;
  }
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? Number(sorted[Math.floor(sorted.length / 2)]?.toFixed(1)) : null;
};
const p95 = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? Number(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]?.toFixed(1)) : null;
};

/** A screenshot of the page, or of a box around `around` (with margin), at 2×. Never fails the run. */
async function shot(page: Page, name: string, around?: Locator | Locator[], margin = 24): Promise<void> {
  try {
    // Past the panels' entrance animation (≤ 220 ms): mid-fade, a panel looks see-through.
    await page.waitForTimeout(450);
    const path = join(OUT, `${name}.png`);
    if (!around) {
      await page.screenshot({ path });
    } else {
      const boxes = (await Promise.all((Array.isArray(around) ? around : [around]).map((l) => l.first().boundingBox()))).filter((b) => b !== null);
      if (!boxes.length) throw new Error("nothing to frame");
      const view = page.viewportSize() ?? { width: 1280, height: 800 };
      const x = Math.max(0, Math.min(...boxes.map((b) => b.x)) - margin);
      const y = Math.max(0, Math.min(...boxes.map((b) => b.y)) - margin);
      const right = Math.min(view.width, Math.max(...boxes.map((b) => b.x + b.width)) + margin);
      const bottom = Math.min(view.height, Math.max(...boxes.map((b) => b.y + b.height)) + margin);
      await page.screenshot({ path, clip: { x, y, width: right - x, height: bottom - y } });
    }
    shots.push(name);
    console.log(`  📷 ${name}`);
  } catch (error) {
    console.log(`  ! ${name}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }
}

/** Runs a part; a failure is logged and the rest goes on (a missing «after» picture is itself a finding). */
async function part(name: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (error) {
    console.log(`  ✗ ${name}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
    metrics[`failed:${name}`] = error instanceof Error ? error.message.split("\n")[0] : String(error);
  }
}

// ---------- fixtures (as in run.ts) ----------

const home = tempDir("pek-shots-home-");
const repo = tempDir("pek-shots-repo-");
execFileSync("git", ["init", "-q", repo]);
for (const piece of ["app", "components"]) cpSync(join(PLAYGROUND, piece), join(repo, piece), { recursive: true });
writeFileSync(join(home, "config.json"), JSON.stringify({ origins: { [APP]: repo } }));
const SESSION_A = "aaaaaaaa-1111-4111-8111-111111111111";
const SESSION_B = "bbbbbbbb-2222-4222-8222-222222222222";
const stubs = tempDir("pek-shots-stubs-");
writeFileSync(
  join(stubs, "agents.json"),
  JSON.stringify([
    { sessionId: SESSION_A, cwd: repo, kind: "interactive", name: "kaffe-4f", status: "idle", startedAt: Date.now() - 600_000 },
    { sessionId: SESSION_B, cwd: repo, kind: "interactive", name: "kaffe-a2", status: "busy", startedAt: Date.now() - 1_200_000 },
  ]),
);
writeFileSync(join(stubs, "claude"), `#!/bin/sh\n[ "$1" = agents ] && exec cat '${join(stubs, "agents.json")}'\nexit 1\n`, { mode: 0o755 });
writeFileSync(join(stubs, "open-terminal"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
const claudeHome = tempDir("pek-shots-claude-");
const transcripts = join(claudeHome, "projects", repo.replace(/[^a-zA-Z0-9]/g, "-"));
mkdirSync(transcripts, { recursive: true });
writeFileSync(
  join(transcripts, `${SESSION_A}.jsonl`),
  `${JSON.stringify({ type: "ai-title", aiTitle: "Rydder i forsiden", sessionId: SESSION_A })}\n${JSON.stringify({ type: "last-prompt", lastPrompt: "gjør knappene litt større", sessionId: SESSION_A })}\n`,
);
writeFileSync(
  join(transcripts, `${SESSION_B}.jsonl`),
  `${JSON.stringify({ type: "ai-title", aiTitle: "Prisside i mørk modus", sessionId: SESSION_B })}\n${JSON.stringify({ type: "last-prompt", lastPrompt: "fiks kontrasten på prisene", sessionId: SESSION_B })}\n`,
);
const env = { ...process.env, PEK_HOME: home, PEK_PORT: String(DAEMON_PORT), PEK_CLAUDE_BIN: join(stubs, "claude"), PEK_TERMINAL_OPEN: join(stubs, "open-terminal"), CLAUDE_CONFIG_DIR: claudeHome };
let token = "";
let daemon: ChildProcess | undefined;

async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`http://127.0.0.1:${DAEMON_PORT}${path}`, {
    method,
    headers: { "x-pek-token": token, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
  return (await response.json()) as T;
}

function pinsOnDisk(): Pin[] {
  const dir = join(repo, ".pek", "pins");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .map((name) => JSON.parse(readFileSync(join(dir, name), "utf8")) as Pin)
    .sort((a, b) => a.number - b.number);
}

function hookOnce(sessionId: string, event: "UserPromptSubmit" | "Stop"): number {
  const input = JSON.stringify(
    event === "Stop"
      ? { session_id: sessionId, cwd: repo, hook_event_name: "Stop", stop_hook_active: false }
      : { session_id: sessionId, cwd: repo, hook_event_name: "UserPromptSubmit", prompt: "hei" },
  );
  const started = performance.now();
  spawnSync(process.execPath, [CLI, "hook"], { env, input });
  return performance.now() - started;
}

async function launch(extension: string | null, scale = 2): Promise<BrowserContext> {
  const profile = tempDir("pek-shots-profile-");
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: findChrome(),
    headless: true,
    viewport: { width: 1280, height: 800 },
    // The library's iframe is drawn at double size in headless with a device scale (plan §7.11, S10e): 1× there.
    deviceScaleFactor: scale,
    args: extension
      ? [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`, "--host-resolver-rules=MAP foreign.test 127.0.0.1", "--enable-unsafe-extension-debugging"]
      : [],
  });
  cleanups.push(() => context.close().catch(() => {}));
  // Input-to-paint durations (Event Timing API) for every event over 16 ms: the honest «does it feel slow?» number.
  // The input's own time stamp: these listeners come before the content script's, so its
  // stopImmediatePropagation cannot hide the event from them.
  await context.addInitScript(() => {
    const w = window as unknown as { __pekEvents: { name: string; duration: number }[]; __pekInput: number };
    w.__pekEvents = [];
    w.__pekInput = 0;
    for (const type of ["mousemove", "pointerdown"]) addEventListener(type, (event) => (w.__pekInput = event.timeStamp), true);
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) w.__pekEvents.push({ name: entry.name, duration: entry.duration });
      }).observe({ type: "event", durationThreshold: 16, buffered: true } as PerformanceObserverInit);
    } catch {
      // Event Timing missing: no numbers, no harm.
    }
  });
  return context;
}

async function serviceWorker(context: BrowserContext): Promise<Worker> {
  return context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
}

async function openApp(context: BrowserContext, path = "/", withOverlay = true): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`${APP}${path}`, { waitUntil: "networkidle" });
  await waitFor("React hydration", () => page.evaluate(() => [...document.querySelectorAll("body *")].some((el) => Object.keys(el).some((k) => k.startsWith("__reactFiber$")))), 20_000);
  if (withOverlay) await page.locator("pek-overlay").waitFor({ state: "attached" });
  return page;
}

async function center(page: Page, selector: string): Promise<{ x: number; y: number }> {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`no box for ${selector}`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function altClick(page: Page, selector: string): Promise<void> {
  const at = await center(page, selector);
  await page.keyboard.down("Alt");
  await page.mouse.move(at.x, at.y, { steps: 3 });
  await page.mouse.click(at.x, at.y);
  await page.keyboard.up("Alt");
  await page.locator("pek-overlay .pek-popover textarea").waitFor();
}

async function newPin(page: Page, selector: string, comment: string): Promise<Pin> {
  const before = pinsOnDisk().length;
  await altClick(page, selector);
  await page.keyboard.type(comment);
  await page.keyboard.press("Enter");
  await waitFor("pin saved", () => pinsOnDisk().length === before + 1);
  const pin = pinsOnDisk().at(-1);
  if (!pin) throw new Error("no pin");
  await page.locator("pek-overlay .pek-popover").waitFor({ state: "detached" }).catch(() => {});
  return pin;
}

const dot = (page: Page, n: number) => page.locator("pek-overlay .pek-dot", { hasText: new RegExp(`^${n}$`) });

/** Main-thread work over `ms` of doing nothing (or while `during` runs), from CDP Performance.getMetrics. */
async function cost(cdp: CDPSession, ms: number, during?: () => Promise<void>): Promise<Record<string, number>> {
  const read = async () => Object.fromEntries(((await cdp.send("Performance.getMetrics")) as { metrics: { name: string; value: number }[] }).metrics.map((m) => [m.name, m.value]));
  const a = await read();
  const started = Date.now();
  if (during) await during();
  const left = ms - (Date.now() - started);
  if (left > 0) await new Promise((r) => setTimeout(r, left));
  const b = await read();
  const seconds = ms / 1000;
  const per = (name: string, scale = 1) => Number((((b[name] ?? 0) - (a[name] ?? 0)) * scale / seconds).toFixed(2));
  return {
    taskMsPerS: per("TaskDuration", 1000),
    scriptMsPerS: per("ScriptDuration", 1000),
    styleMsPerS: per("RecalcStyleDuration", 1000),
    layoutMsPerS: per("LayoutDuration", 1000),
    styleRecalcsPerS: per("RecalcStyleCount"),
    layoutsPerS: per("LayoutCount"),
  };
}

function startForeignSite(): Promise<number> {
  const html = `<!doctype html><meta charset="utf-8"><title>Brukt kaffe</title>
<style>:root{--brand:#5e6ad2;--radius:12px} body{font:16px system-ui;background:#f6f6fb;margin:40px;color:#1d1d2b}
.cta{display:inline-block;padding:14px 22px;border:0;border-radius:var(--radius);background:var(--brand);color:#fff;font-weight:600;box-shadow:0 8px 24px rgb(94 106 210 / .35)}
.card{margin-top:40px;width:360px;padding:24px;border-radius:16px;background:#fff;box-shadow:0 2px 12px rgb(0 0 0 / .08)}</style>
<button class="cta">Start free trial</button>
<div class="card"><h3>Pro</h3><p>Unlimited roasts, cancel any time.</p></div>`;
  const server = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(html);
  });
  cleanups.push(() => new Promise<void>((done) => server.close(() => done())));
  return new Promise((done) => server.listen(0, "127.0.0.1", () => done((server.address() as AddressInfo).port)));
}

function sizes(dir: string): Record<string, number> {
  const out: Record<string, number> = {};
  const walk = (at: string) => {
    for (const name of readdirSync(at)) {
      const path = join(at, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(js|css|html)$/.test(name)) out[relative(dir, path).replace(/-[A-Za-z0-9_]{8}\./, ".")] = statSync(path).size;
    }
  };
  walk(dir);
  return out;
}

// ---------- the run ----------

async function main(): Promise<void> {
  console.log(`Pek shots → ${OUT} (${metrics.commit as string})`);
  for (const path of [CLI, EXT, BUILD]) if (!existsSync(path)) throw new Error(`mangler ${path}: kjør pnpm -r build og build:e2e`);
  metrics.bundle = sizes(BUILD);

  daemon = spawn(process.execPath, [CLI, "start"], { env, stdio: ["ignore", "ignore", "pipe"] });
  cleanups.push(() => daemon?.kill("SIGTERM"));
  token = await waitFor("token", () => (existsSync(join(home, "token")) ? readFileSync(join(home, "token"), "utf8").trim() : null));
  await waitFor("daemon", async () => (await fetch(`http://127.0.0.1:${DAEMON_PORT}/health`, { headers: { "x-pek-token": token } })).ok);

  if (!(await isUp(APP))) {
    const dev = spawn("pnpm", ["exec", "next", "dev", "--port", "3110"], { cwd: PLAYGROUND, stdio: "ignore", detached: true });
    cleanups.push(() => dev.pid && process.kill(-dev.pid, "SIGTERM"));
    await waitFor("next dev", () => isUp(APP), 90_000);
  }

  // Control: the playground without Pek, so the overlay's own idle cost can be told apart from Next's.
  await part("control", async () => {
    const plain = await launch(null);
    const page = await openApp(plain, "/", false);
    const cdp = await plain.newCDPSession(page);
    await cdp.send("Performance.enable");
    await page.waitForTimeout(1500);
    metrics.idleWithoutPek = await cost(cdp, IDLE_MS);
    await plain.close();
  });

  const context = await launch(EXT);
  const worker = await serviceWorker(context);
  const extensionId = new URL(worker.url()).host;
  await worker.evaluate(async ([t, port]) => chrome.storage.local.set({ "pek:settings": { token: t, port }, "pek:refs": { allSites: true, neverHere: [] } }), [token, DAEMON_PORT] as const);

  // ---- settings page ----
  await part("options", async () => {
    const options = await context.newPage();
    for (const scheme of ["light", "dark"] as const) {
      await options.emulateMedia({ colorScheme: scheme });
      await options.goto(`chrome-extension://${extensionId}/options.html`);
      await waitFor("connected", async () => (await options.getByTestId("connection").textContent())?.includes("ilkoblet"));
      await options.waitForTimeout(300);
      await options.screenshot({ path: join(OUT, `01-options-${scheme}.png`), fullPage: true });
      shots.push(`01-options-${scheme}`);
      console.log(`  📷 01-options-${scheme}`);
      // A close-up of the status card (the new page only; the old one has none): for the landing page.
      if (scheme === "light" && (await options.locator(".pek-card-box").count())) await shot(options, "01-options-status", options.locator(".pek-card-box").first(), 16);
    }
    await options.close();
  });

  const page = await openApp(context, "/");
  const cdp = await context.newCDPSession(page);
  await cdp.send("Performance.enable");

  await part("idle, no pins", async () => {
    await page.waitForTimeout(1500);
    metrics.idleNoPins = await cost(cdp, IDLE_MS);
  });

  // ---- hover, popover, picker ----
  await part("hover", async () => {
    const at = await center(page, "[data-testid=product-etiopia] button");
    await page.keyboard.down("Alt");
    await page.mouse.move(at.x, at.y, { steps: 3 });
    await page.locator("pek-overlay .pek-label").waitFor();
    await page.waitForTimeout(400); // the component chain arrives after the selector
    await shot(page, "02-hover", [page.locator("[data-testid=product-etiopia]"), page.locator("pek-overlay .pek-label")], 32);
    await page.keyboard.up("Alt");
  });

  await part("hover latency", async () => {
    // Input → first change in the overlay, and → the label's final text (selector, then the component chain).
    const targets = ["[data-testid=product-etiopia] h3", "[data-testid=product-colombia] button", "[data-testid=product-kenya] p", "header a[href='/pricing']", "[data-testid=product-colombia] h3", "[data-testid=logo]"];
    const points = await Promise.all(targets.map((s) => center(page, s)));
    await page.evaluate(() => {
      const root = document.querySelector("pek-overlay")?.shadowRoot;
      const w = window as unknown as { __pekHover: { t0: number; first: number; last: number } };
      w.__pekHover = { t0: 0, first: 0, last: 0 };
      if (!root) return;
      new MutationObserver(() => {
        const now = performance.now();
        if (!w.__pekHover.t0) return;
        if (!w.__pekHover.first) w.__pekHover.first = now;
        w.__pekHover.last = now;
      }).observe(root, { subtree: true, childList: true, characterData: true, attributes: true });
    });
    await page.keyboard.down("Alt");
    await page.mouse.move(points[0]!.x, points[0]!.y);
    await page.waitForTimeout(400);
    const first: number[] = [];
    const settled: number[] = [];
    for (let round = 0; round < 4; round++) {
      for (const point of points) {
        await page.evaluate(() => {
          const w = window as unknown as { __pekHover: { t0: number; first: number; last: number } };
          w.__pekHover = { t0: 1, first: 0, last: 0 };
        });
        await page.mouse.move(point.x, point.y);
        await page.waitForTimeout(350);
        const r = await page.evaluate(() => {
          const w = window as unknown as { __pekHover: { first: number; last: number }; __pekInput: number };
          return { input: w.__pekInput, first: w.__pekHover.first, last: w.__pekHover.last };
        });
        if (r.first && r.input) first.push(r.first - r.input);
        if (r.last && r.input) settled.push(r.last - r.input);
      }
    }
    await page.keyboard.up("Alt");
    metrics.hover = { samples: first.length, firstChangeMedianMs: median(first), firstChangeP95Ms: p95(first), labelDoneMedianMs: median(settled), labelDoneP95Ms: p95(settled) };
  });

  let pins: Pin[] = [];
  await part("popovers", async () => {
    await page.evaluate(() => {
      const root = document.querySelector("pek-overlay")?.shadowRoot;
      const w = window as unknown as { __pekPopover: number };
      w.__pekPopover = 0;
      if (!root) return;
      const observer = new MutationObserver(() => {
        if (root.querySelector(".pek-popover textarea")) {
          w.__pekPopover = performance.now();
          observer.disconnect();
        }
      });
      observer.observe(root, { subtree: true, childList: true });
    });
    await altClick(page, "[data-testid=product-etiopia] h3");
    metrics.popoverOpenMs = await page.evaluate(() => {
      const w = window as unknown as { __pekPopover: number; __pekInput: number };
      return Number((w.__pekPopover - w.__pekInput).toFixed(1));
    });
    await page.keyboard.type("Navnet bør stå tydeligere");
    await shot(page, "03-popover-light", [page.locator("[data-testid=product-etiopia]"), page.locator("pek-overlay .pek-popover")]);
    await page.keyboard.press("Enter");
    await waitFor("pin 1", () => pinsOnDisk().length === 1);

    await altClick(page, "header a.bg-indigo-600");
    await page.keyboard.type("Litt mindre knapp");
    await shot(page, "04-popover-dark-surface", [page.locator("header a.bg-indigo-600"), page.locator("pek-overlay .pek-popover")]);
    await page.keyboard.press("Enter");
    await waitFor("pin 2", () => pinsOnDisk().length === 2);

    await altClick(page, "section h1");
    await page.keyboard.type("Kortere overskrift");
    await shot(page, "05-popover-gradient", [page.locator("section h1"), page.locator("pek-overlay .pek-popover")]);
    await page.keyboard.press("Enter");
    await waitFor("pin 3", () => pinsOnDisk().length === 3);

    await altClick(page, "[data-testid=product-colombia] button");
    await page.keyboard.type("Samme farge som hovedknappen");
    await page.keyboard.press("Meta+Enter");
    await page.locator("pek-overlay .pek-picker").waitFor();
    await waitFor("sessions listed", async () => (await page.locator("pek-overlay .pek-picker").textContent())?.includes("Rydder"));
    await shot(page, "06-picker", [page.locator("[data-testid=product-colombia]"), page.locator("pek-overlay .pek-picker")]);
    await page.keyboard.press("Escape");
    await waitFor("pin 4", () => pinsOnDisk().length === 4);
    pins = pinsOnDisk();
  });

  // ---- statuses: working, waiting for you, picked up, open ----
  await part("statuses", async () => {
    const [p1, p2, p3] = pins;
    if (!p1 || !p2 || !p3) throw new Error("pins missing");
    await api("PATCH", `/pins/${p1.id}`, { status: "in_progress", statusNote: "leser ProductCard.tsx" });
    await api("POST", `/pins/${p2.id}/messages`, { from: "agent", text: "Mener du knappen i menyen, eller alle knappene?" });
    await api("POST", `/pins/${p3.id}/send`, { to: "session", sessionId: SESSION_A });
    hookOnce(SESSION_A, "UserPromptSubmit"); // delivers #3 to session A
    await page.reload({ waitUntil: "networkidle" });
    await page.locator("pek-overlay").waitFor({ state: "attached" });
    await dot(page, 4).waitFor({ timeout: 10_000 });
    await page.waitForTimeout(800);
    await shot(page, "07-dots");
    for (const n of [1, 2, 3, 4]) {
      const state = await dot(page, n).getAttribute("data-status");
      metrics[`dot${n}`] = state;
    }
  });

  await part("idle with pins", async () => {
    await page.mouse.move(5, 790);
    await page.waitForTimeout(1500);
    metrics.idleFourPins = await cost(cdp, IDLE_MS);
    // The same with prefers-reduced-motion (Pek turns its animations off): what the animations cost.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.waitForTimeout(500);
    metrics.idleFourPinsNoMotion = await cost(cdp, IDLE_MS);
    await page.emulateMedia({ reducedMotion: "no-preference" });
  });

  await part("scroll", async () => {
    metrics.scrollFourPins = await cost(cdp, 3000, async () => {
      for (let i = 0; i < 30; i++) {
        await page.mouse.wheel(0, i < 15 ? 40 : -40);
        await page.waitForTimeout(50);
      }
    });
  });

  await part("cards", async () => {
    await dot(page, 2).click();
    await page.locator("pek-overlay .pek-card").waitFor();
    await page.waitForTimeout(300);
    await shot(page, "08-card-question", [dot(page, 2), page.locator("pek-overlay .pek-card")]);
    await dot(page, 2).click();
    await dot(page, 3).click();
    await page.locator("pek-overlay .pek-card").waitFor();
    await page.waitForTimeout(300);
    await shot(page, "09-card-delivered", [dot(page, 3), page.locator("pek-overlay .pek-card")]);
    await dot(page, 3).click();
    await dot(page, 1).click();
    await page.locator("pek-overlay .pek-card").waitFor();
    await page.waitForTimeout(300);
    await shot(page, "10-card-working", [dot(page, 1), page.locator("pek-overlay .pek-card")]);
    await dot(page, 1).click();
  });

  await part("toast and rail", async () => {
    const p1 = pins[0];
    if (!p1) throw new Error("no pin 1");
    await api("PATCH", `/pins/${p1.id}`, { status: "fixed", statusNote: "Navnet er nå 18 px og halvfet" });
    await page.locator("pek-overlay .pek-toast").waitFor({ timeout: 8000 });
    await page.waitForTimeout(400);
    await shot(page, "11-toast", page.locator("pek-overlay .pek-toast"), 40);
    await page.keyboard.down("Alt");
    await page.locator("pek-overlay .pek-rail").waitFor();
    await page.waitForTimeout(500);
    await shot(page, "12-rail", page.locator("pek-overlay .pek-rail"), 48);
    await page.keyboard.up("Alt");
  });

  await part("area", async () => {
    const from = await center(page, "[data-testid=product-etiopia]");
    const to = await center(page, "[data-testid=product-kenya]");
    await page.keyboard.down("Alt");
    await page.mouse.move(from.x - 120, from.y - 70, { steps: 2 });
    await page.mouse.down();
    await page.mouse.move(to.x + 120, to.y + 70, { steps: 10 });
    await page.mouse.up();
    await page.keyboard.up("Alt");
    await page.locator("pek-overlay .pek-popover textarea").waitFor();
    await page.waitForTimeout(300);
    await shot(page, "13-area");
    metrics.idleAreaOpen = await cost(cdp, 5000);
    await page.keyboard.press("Escape");
  });

  await part("dark look", async () => {
    await worker.evaluate(async () => chrome.storage.local.set({ "pek:look": { theme: "dark" } }));
    await page.waitForTimeout(300);
    await altClick(page, "[data-testid=product-kenya] h3");
    await page.keyboard.type("Mer luft over prisen");
    await shot(page, "14-popover-dark-look", [page.locator("[data-testid=product-kenya]"), page.locator("pek-overlay .pek-popover")]);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await worker.evaluate(async () => chrome.storage.local.set({ "pek:look": { theme: "auto" } }));
  });

  // ---- references: capture on another site, the library, the settings tab ----
  const FOREIGN = `http://foreign.test:${await startForeignSite()}`;
  await part("capture", async () => {
    const foreign = await context.newPage();
    await foreign.goto(`${FOREIGN}/`, { waitUntil: "load" });
    for (const [selector, note] of [[".cta", "liker radiusen #knapp"], [".card", "rolig kort #kort"]] as const) {
      const at = await center(foreign, selector);
      await foreign.keyboard.down("Shift");
      await foreign.keyboard.down("Alt");
      await foreign.mouse.move(at.x - 3, at.y, { steps: 2 });
      await foreign.mouse.move(at.x, at.y, { steps: 2 });
      await foreign.mouse.click(at.x, at.y);
      await foreign.keyboard.up("Alt");
      await foreign.keyboard.up("Shift");
      await foreign.locator("pek-refs .pek-ref-popover textarea").waitFor();
      await foreign.keyboard.type(note);
      if (selector === ".cta") await shot(foreign, "15-capture", [foreign.locator(selector), foreign.locator("pek-refs .pek-ref-popover")]);
      await foreign.keyboard.press("Enter");
      await foreign.locator("pek-refs .pek-toast").waitFor({ timeout: 8000 });
      if (selector === ".cta") await shot(foreign, "16-capture-toast", foreign.locator("pek-refs .pek-toast"), 40);
      await foreign.waitForTimeout(400);
    }
    await foreign.close();
  });

  // The library and the settings page at 1× (see launch): a second browser on the same daemon and bank.
  const flat = await launch(EXT, 1);
  const flatWorker = await serviceWorker(flat);
  const flatId = new URL(flatWorker.url()).host;
  await part("options before setup", async () => {
    const options = await flat.newPage();
    await options.emulateMedia({ colorScheme: "light" });
    await options.goto(`chrome-extension://${flatId}/options.html`);
    await options.waitForTimeout(800);
    await options.screenshot({ path: join(OUT, "00-options-setup.png"), fullPage: true });
    shots.push("00-options-setup");
    console.log("  📷 00-options-setup");
    await options.close();
  });
  await flatWorker.evaluate(async ([t, port]) => chrome.storage.local.set({ "pek:settings": { token: t, port } }), [token, DAEMON_PORT] as const);

  await part("library", async () => {
    const foreign = await flat.newPage();
    await foreign.goto(`${FOREIGN}/`, { waitUntil: "load" });
    const browserCdp = await flat.browser()?.newBrowserCDPSession();
    if (!browserCdp) throw new Error("no browser CDP");
    const { targetInfos } = (await browserCdp.send("Target.getTargets", { filter: [{ type: "tab" }] } as never)) as unknown as { targetInfos: { targetId: string; url: string }[] };
    const tab = targetInfos.find((info) => info.url.startsWith(FOREIGN));
    if (!tab) throw new Error("no tab");
    const started = performance.now();
    await browserCdp.send("Extensions.triggerAction" as never, { id: flatId, targetId: tab.targetId } as never);
    // The icon turns on Pek-modus (#30); the library opens from the rail. (An older build opens the library itself.)
    const rail = foreign.locator("pek-refs [data-testid=rail-library]");
    if (await rail.waitFor({ timeout: 2000 }).then(() => true, () => false)) await rail.click();
    await foreign.locator("pek-refs [data-testid=bank-panel]").waitFor();
    await waitFor("library cards", async () => (await foreign.frameLocator("pek-refs .pek-bank__frame").locator("[data-testid=library-card]").count()) >= 2);
    metrics.libraryOpenMs = Number((performance.now() - started).toFixed(0));
    await foreign.waitForTimeout(600);
    await shot(foreign, "17-library");
    await foreign.close();
  });

  await part("settings references", async () => {
    const options = await flat.newPage();
    await options.emulateMedia({ colorScheme: "light" });
    await options.goto(`chrome-extension://${flatId}/options.html#referanser`);
    await waitFor("library in settings", async () => (await options.frameLocator("iframe").locator("[data-testid=library-card]").count()) >= 2);
    await options.waitForTimeout(500);
    await options.screenshot({ path: join(OUT, "18-options-references.png") });
    shots.push("18-options-references");
    console.log("  📷 18-options-references");
    await options.close();
  });

  // ---- the hook's budget (< 200 ms, CLAUDE.md) ----
  // ---- selected text (plan §7.12): four text pins beside the four element pins, and what they add ----
  // (A daemon from before protocol 6 rejects them: on such a build this part fails and is noted, nothing else.)
  await part("text pins", async () => {
    const words: [string, string][] = [["etiopia", "sitrus"], ["colombia", "rødt eple"], ["kenya", "Solbær"], ["kenya", "grapefrukt"]];
    for (const [product, exact] of words) {
      await api("POST", "/pins", {
        comment: `tekst: ${exact}`,
        target: { kind: "text", exact, prefix: "", suffix: "", selector: `[data-testid="product-${product}"] p`, tagName: "p", componentChain: ["ProductCard"], rect: { x: 0, y: 0, width: 1, height: 1 } },
        page: { url: `${APP}/`, origin: APP, route: "/", viewport: { width: 1280, height: 800, dpr: 2 } },
      });
    }
    await page.reload({ waitUntil: "networkidle" });
    await page.locator("pek-overlay").waitFor({ state: "attached" });
    await waitFor("highlighters", async () => (await page.locator("pek-overlay .pek-highlight").count()) >= 4, 10_000);
    await page.mouse.move(5, 790);
    await page.waitForTimeout(1500);
    await shot(page, "21-text-pins", page.locator("#produkter"));
    metrics.idleFourPinsFourText = await cost(cdp, IDLE_MS);
    metrics.scrollFourPinsFourText = await cost(cdp, 3000, async () => {
      for (let i = 0; i < 30; i++) {
        await page.mouse.wheel(0, i < 15 ? 40 : -40);
        await page.waitForTimeout(50);
      }
    });
  });

  // The same on a page whose DOM keeps changing (the rotating word on /pricing, every 2 s): each change re-indexes
  // the page's text for the text pins. Idle cost without, then with, one text pin there.
  await part("text pin on a changing page", async () => {
    await page.goto(`${APP}/pricing`, { waitUntil: "networkidle" });
    await page.locator("pek-overlay").waitFor({ state: "attached" });
    await page.mouse.move(5, 790);
    await page.waitForTimeout(1500);
    metrics.idleChangingNoText = await cost(cdp, IDLE_MS);
    await api("POST", "/pins", {
      comment: "tekst på en side som endrer seg",
      target: { kind: "text", exact: "Send oss en linje", prefix: "", suffix: "", selector: "#kontakt p", tagName: "p", componentChain: ["PricingPage"], rect: { x: 0, y: 0, width: 1, height: 1 } },
      page: { url: `${APP}/pricing`, origin: APP, route: "/pricing", viewport: { width: 1280, height: 800, dpr: 2 } },
    });
    await page.reload({ waitUntil: "networkidle" });
    await page.locator("pek-overlay").waitFor({ state: "attached" });
    await waitFor("its highlighter", async () => (await page.locator("pek-overlay .pek-highlight").count()) >= 1, 10_000);
    await page.mouse.move(5, 790);
    await page.waitForTimeout(1500);
    metrics.idleChangingOneText = await cost(cdp, IDLE_MS);
    await page.goto(`${APP}/`, { waitUntil: "networkidle" });
    await page.locator("pek-overlay").waitFor({ state: "attached" });
  });

  // ---- the rail (#30): Pek-modus, the pin list, the four edges, the library beside it, the rail on another site ----
  // At 1×, in the second browser: the library's iframe is drawn right there (S10e).
  await part("rail", async () => {
    const app = await flat.newPage();
    await app.goto(`${APP}/`, { waitUntil: "networkidle" });
    await app.locator("pek-overlay").waitFor({ state: "attached" });
    await app.waitForTimeout(1500);
    const toggle = () =>
      flatWorker.evaluate(async (origin) => {
        for (const tab of await chrome.tabs.query({ url: `${origin}/*` })) if (tab.id !== undefined) await chrome.tabs.sendMessage(tab.id, { type: "pek:toggle-mode" });
      }, APP);
    const pins = app.locator("pek-overlay [data-testid=pins]");
    const drag = async (x: number, y: number) => {
      const grip = await app.locator("pek-overlay [data-testid=rail-grip]").boundingBox();
      if (!grip) throw new Error("no grip");
      await app.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
      await app.mouse.down();
      await app.mouse.move(x, y, { steps: 8 });
      await app.mouse.up();
      await app.waitForTimeout(300);
    };
    await toggle();
    await app.locator("pek-overlay [data-testid=mode-frame]").waitFor();
    await app.mouse.move(640, 760);
    await shot(app, "22-rail-mode");
    await pins.click();
    await app.locator("pek-overlay [data-testid=pins-panel]").waitFor();
    await shot(app, "23-pin-list");
    await pins.click();
    await drag(30, 400);
    await pins.click();
    await shot(app, "24-rail-left");
    await pins.click();
    await drag(640, 30);
    await pins.click();
    await shot(app, "25-rail-top");
    await pins.click();
    await drag(640, 780);
    await app.locator("pek-overlay [data-testid=rail-library]").click();
    await app.locator("pek-refs [data-testid=bank-panel]").waitFor();
    await waitFor("library cards", async () => (await app.frameLocator("pek-refs .pek-bank__frame").locator("[data-testid=library-card]").count()) >= 1, 8000);
    await app.waitForTimeout(500);
    await shot(app, "26-rail-bottom-library");
    await app.locator("pek-overlay [data-testid=rail-library]").click();
    await drag(1250, 400);
    await toggle();
    await app.close();

    const foreign = await flat.newPage();
    await foreign.goto(`${FOREIGN}/`, { waitUntil: "load" });
    const browserCdp = await flat.browser()?.newBrowserCDPSession();
    if (!browserCdp) throw new Error("no browser CDP");
    const { targetInfos } = (await browserCdp.send("Target.getTargets", { filter: [{ type: "tab" }] } as never)) as unknown as { targetInfos: { targetId: string; url: string }[] };
    const tab = targetInfos.find((info) => info.url.startsWith(FOREIGN));
    if (!tab) throw new Error("no tab");
    await browserCdp.send("Extensions.triggerAction" as never, { id: flatId, targetId: tab.targetId } as never);
    await foreign.locator("pek-refs [data-testid=rail]").waitFor();
    const at = await center(foreign, ".card h3");
    await foreign.mouse.move(at.x, at.y, { steps: 3 });
    await foreign.mouse.click(at.x, at.y);
    await foreign.locator("pek-refs .pek-ref-popover textarea").waitFor();
    await foreign.keyboard.type("rolig overskrift #type");
    await foreign.keyboard.press("Enter");
    await foreign.locator("pek-refs .pek-toast").waitFor({ timeout: 8000 });
    await foreign.locator("pek-refs [data-testid=captured]").click();
    await foreign.locator("pek-refs [data-testid=captured-panel]").waitFor();
    await foreign.mouse.move(640, 760);
    await shot(foreign, "27-rail-foreign");
    await foreign.close();
  });

  await part("hook timing", async () => {
    const prompt: number[] = [];
    const stop: number[] = [];
    for (let i = 0; i < 15; i++) {
      prompt.push(hookOnce(SESSION_B, "UserPromptSubmit"));
      stop.push(hookOnce(SESSION_B, "Stop"));
    }
    metrics.hook = { promptMedianMs: median(prompt), promptP95Ms: p95(prompt), stopMedianMs: median(stop), stopP95Ms: p95(stop) };
  });

  // ---- the daemon goes away ----
  await part("daemon down", async () => {
    daemon?.kill("SIGTERM");
    await waitFor("daemon gone", async () => !(await isUp(`http://127.0.0.1:${DAEMON_PORT}/health`)));
    await page.reload({ waitUntil: "networkidle" });
    await page.locator("pek-overlay").waitFor({ state: "attached" });
    await page.waitForTimeout(2500);
    await page.keyboard.down("Alt");
    await page.waitForTimeout(500);
    await shot(page, "19-daemon-down-alt");
    await page.keyboard.up("Alt");
    // The warning's panel (new with #26; the old overlay has no such button, so nothing is taken there).
    const status = page.locator("pek-overlay [data-testid=daemon-status]");
    if (await status.count()) {
      await status.click();
      await page.locator("pek-overlay [data-testid=daemon-panel]").waitFor();
      await shot(page, "19-daemon-panel", [status, page.locator("pek-overlay [data-testid=daemon-panel]")], 32);
      await page.locator('pek-overlay [data-testid=daemon-panel] [aria-label="Lukk"]').click();
    }
    await altClick(page, "[data-testid=product-etiopia] h3");
    await page.keyboard.type("Noe");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(1500);
    await shot(page, "20-daemon-down-save", [page.locator("[data-testid=product-etiopia]"), page.locator("pek-overlay .pek-popover")]);
    await page.keyboard.press("Escape");
  });

  metrics.events = await page.evaluate(() => {
    const list = (window as unknown as { __pekEvents?: { name: string; duration: number }[] }).__pekEvents ?? [];
    const by: Record<string, number> = {};
    for (const entry of list) by[entry.name] = Math.max(by[entry.name] ?? 0, entry.duration);
    return { over16ms: list.length, slowestByType: by };
  });
  metrics.shots = shots;
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    writeFileSync(join(OUT, "metrics.json"), `${JSON.stringify(metrics, null, 2)}\n`);
    console.log(`\n${shots.length} bilder og metrics.json i ${OUT}`);
    // A browser or server that will not close must not keep the run alive.
    for (const cleanup of cleanups.reverse()) await Promise.race([Promise.resolve().then(cleanup).catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);
    process.exit();
  });
