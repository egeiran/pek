// S10: (a) tabCapture from a page click / with host permission, frame rate; (b) extension iframe vs strict CSP;
// (c) custom properties in getComputedStyle.  node run.mjs
import { chromium } from "../../packages/e2e/node_modules/playwright-core/index.mjs";
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const EXT = join(here, "ext");
const CHROME = process.env.CHROME_PATH ?? join(homedir(), "Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing");
const PORT = 4796;
const page = (body) => `<!doctype html><meta charset="utf-8"><style>:root{--brand:#ff3366;--radius:12px}#probe{color:var(--brand);border-radius:var(--radius);--local:3px}</style><body style="background:rgb(250,240,200)"><button id="probe">Kjøp</button>${body}</body>`;
const server = createServer((req, res) => {
  const strict = req.url.startsWith("/strict");
  const headers = { "content-type": "text/html" };
  if (strict) headers["content-security-policy"] = "default-src 'none'; style-src 'unsafe-inline'; frame-src 'none'; child-src 'none'; script-src 'none'";
  res.writeHead(200, headers);
  res.end(page(strict ? "<p>strict</p>" : "<p>plain</p>"));
}).listen(PORT, "127.0.0.1");

const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), "pek-s10-")), {
  executablePath: CHROME, headless: false,
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, "--host-resolver-rules=MAP foreign.test 127.0.0.1"],
});
const sw = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
const tab = context.pages()[0] ?? (await context.newPage());
const out = {};
for (const path of ["/plain", "/strict"]) {
  await tab.goto(`http://foreign.test:${PORT}${path}`);
  await tab.waitForTimeout(800);
  const pageView = await tab.evaluate(() => {
    const host = document.querySelector("#s10-host");
    const frame = host?.shadowRoot?.querySelector("iframe");
    let readable = "n/a";
    try { readable = frame?.contentDocument ? "READABLE" : "null contentDocument"; } catch (e) { readable = "throws: " + e.name; }
    return { contentRan: document.documentElement.dataset.s10ContentRan, frameLoad: document.documentElement.dataset.s10FrameLoad, frameSrc: frame?.src, readable };
  });
  out[path] = pageView;
}
// (a) click with ⇧⌥ (content script → background → getMediaStreamId)
await tab.goto(`http://foreign.test:${PORT}/plain`); await tab.waitForTimeout(500);
await tab.keyboard.down("Shift"); await tab.keyboard.down("Alt");
await tab.click("#probe", { modifiers: ["Shift", "Alt"] });
await tab.keyboard.up("Alt"); await tab.keyboard.up("Shift");
await tab.waitForTimeout(800);
out.streamFromClick = await tab.evaluate(() => document.documentElement.dataset.s10Stream);
const tabId = await sw.evaluate(async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id);
out.streamFromBackground = await sw.evaluate((id) => self.tryStream(id), tabId);
const winId = await sw.evaluate(async () => (await chrome.windows.getCurrent()).id);
out.captureVisibleTabRate = await sw.evaluate((w) => self.captureRate(w, 6), winId);
if (out.streamFromBackground.ok) out.frames = await sw.evaluate((id) => self.recordFrames(id, 8, 250), tabId);
out.log = await sw.evaluate(() => self.s10log);
console.log(JSON.stringify(out, null, 2));
await context.close(); server.close();
