// S5 runner: can the extension background call http://127.0.0.1:4747 with X-Pek-Token?
//   node run.mjs
import { chromium } from "playwright-core";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { startStub } from "./stub-daemon.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const CHROME =
  process.env.CHROME_PATH ??
  join(homedir(), "Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing");
const EXT_HOST = join(here, "ext-host");
const EXT_NOHOST = join(here, "ext-nohost");

const token = randomUUID();
const { server: stub, log } = await startStub({ token });
const pageServer = createServer((_, res) => {
  res.writeHead(200, { "content-type": "text/html" });
  res.end("<!doctype html><title>S5 page</title><p>S5 test page on :4749</p>");
}).listen(4749, "127.0.0.1");
// LNA control: Chrome is told to treat 127.0.0.1:4751 as a *public* address, so a page there
// fetching 127.0.0.1:4747 is public → loopback, which Local Network Access must stop.
const publicPageServer = createServer((_, res) => {
  res.writeHead(200, { "content-type": "text/html" });
  res.end("<!doctype html><title>S5 public page</title><p>Pretends to be a public site</p>");
}).listen(4751, "127.0.0.1");

const profile = mkdtempSync(join(tmpdir(), "pek-s5-"));
const context = await chromium.launchPersistentContext(profile, {
  executablePath: CHROME,
  headless: false,
  args: [
    `--disable-extensions-except=${EXT_HOST},${EXT_NOHOST}`,
    `--load-extension=${EXT_HOST},${EXT_NOHOST}`,
    "--ip-address-space-overrides=127.0.0.1:4751=public",
  ],
});

const rows = [];
async function check(name, fn, expect) {
  log.length = 0;
  const result = await fn();
  await new Promise((r) => setTimeout(r, 100));
  const seen = log.map((e) => `${e.method} ${e.path} origin=${e.origin ?? "-"}${e.lnaPreflight ? ` lna=${e.lnaPreflight}` : ""}`);
  const pass = expect(result);
  rows.push({ name, pass, result, seen });
  console.log(`\n${pass ? "OK " : "BAD"} ${name}\n  result: ${JSON.stringify(result)}\n  daemon saw: ${seen.join(" | ") || "(nothing)"}`);
}

try {
  while (context.serviceWorkers().length < 2) await context.waitForEvent("serviceworker");
  const byName = {};
  for (const sw of context.serviceWorkers()) byName[await sw.evaluate(() => chrome.runtime.getManifest().name)] = sw;
  const host = Object.entries(byName).find(([n]) => n.includes("with host"))[1];
  const nohost = Object.entries(byName).find(([n]) => n.includes("no host"))[1];
  console.log("Chrome", context.browser()?.version() ?? "", "| ext ids:", host.url().split("/")[2], nohost.url().split("/")[2]);

  await check("background (host_permissions) GET /health with token", () => host.evaluate((t) => self.daemonFetch({ token: t }), token), (r) => r.status === 200);
  await check("background (host_permissions) GET /health without token", () => host.evaluate(() => self.daemonFetch({})), (r) => r.status === 401);
  await check(
    "background (host_permissions) POST /pins JSON with token",
    () => host.evaluate((t) => self.daemonFetch({ token: t, path: "/pins", method: "POST", body: { comment: "gjør mindre" } }), token),
    (r) => r.status === 200 && r.json?.echo?.comment === "gjør mindre",
  );
  await check("background (NO host_permissions) GET /health with token", () => nohost.evaluate((t) => self.daemonFetch({ token: t }), token), (r) => !!r.error);

  const page = context.pages()[0] ?? (await context.newPage());
  await page.goto("http://127.0.0.1:4749/");
  await page.waitForTimeout(300);
  await check(
    "page :4749 → content script → background → daemon (viaBackground: 200) + content script direct fetch (direct: blocked)",
    () =>
      page.evaluate(
        (t) =>
          new Promise((resolve) => {
            window.addEventListener("message", (e) => e.data?.__s5 === "result" && resolve(e.data));
            window.postMessage({ __s5: "run", token: t }, location.origin);
          }),
        token,
      ),
    (r) => r.viaBackground?.status === 200 && !!r.direct?.error,
  );

  // LNA positive control. A simple no-cors GET is not subject to CORS, so without LNA it would
  // reach the stub (and be logged). If LNA is active, Chrome stops it before it is sent.
  await page.goto("http://127.0.0.1:4751/");
  await check(
    "LNA control: 'public' page → no-cors GET to 127.0.0.1:4747 (expected: never reaches daemon)",
    async () => {
      const outcome = await page.evaluate(() =>
        Promise.race([
          fetch("http://127.0.0.1:4747/health", { mode: "no-cors" }).then((r) => ({ type: r.type }), (e) => ({ error: String(e) })),
          new Promise((r) => setTimeout(() => r({ pending: "no answer after 3 s (permission prompt?)" }), 3000)),
        ]),
      );
      return outcome;
    },
    () => log.length === 0,
  );
  // With that same browser (LNA demonstrably on), the background call must still succeed.
  await check("background (host_permissions) GET /health with token, active tab = 'public' page", () => host.evaluate((t) => self.daemonFetch({ token: t }), token), (r) => r.status === 200);
} finally {
  await context.close();
  rmSync(profile, { recursive: true, force: true });
  stub.close();
  pageServer.close();
  publicPageServer.close();
}

const green = rows.every((r) => r.pass);
console.log(`\nS5: ${green ? "GREEN" : "RED"}`);
process.exit(green ? 0 : 1);
