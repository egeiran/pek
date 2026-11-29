// S10a part 2: after a real "invocation" (CDP Extensions.triggerAction ≈ toolbar click), does tabCapture work, and at what frame rate?
import { chromium } from "../../packages/e2e/node_modules/playwright-core/index.mjs";
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const EXT = join(here, "ext");
const CHROME = process.env.CHROME_PATH ?? join(homedir(), "Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing");
const PORT = 4797;
const server = createServer((_, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end(`<!doctype html><body style="background:rgb(10,200,30)"><button id=probe style="transition:transform 1s">Kjøp</button><script>setInterval(()=>document.body.style.background=document.body.style.background.includes('200')?'rgb(200,10,30)':'rgb(10,200,30)',300)</script>`); }).listen(PORT, "127.0.0.1");
const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), "pek-s10b-")), {
  executablePath: CHROME, headless: false,
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, "--host-resolver-rules=MAP foreign.test 127.0.0.1", "--enable-unsafe-extension-debugging"],
});
const sw = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
const extId = sw.url().split("/")[2];
const tab = context.pages()[0] ?? (await context.newPage());
await tab.goto(`http://foreign.test:${PORT}/`); await tab.waitForTimeout(500);
const out = {};
const cdp = await context.newCDPSession(tab); const bcdp = context.browser() ? await context.browser().newBrowserCDPSession() : null; out.hasBrowser = !!bcdp;
try {
  const { targetInfos } = await bcdp.send("Target.getTargets", { filter: [{ type: "tab" }] });
  out.tabTargets = targetInfos.map((t) => t.type + " " + t.url);
  const tabTarget = targetInfos.find((t) => t.url.includes("foreign.test"));
  out.trigger = await bcdp.send("Extensions.triggerAction", { id: extId, targetId: tabTarget.targetId }).then(() => "ok", (e) => "error: " + e.message);
} catch (e) { out.trigger = "error: " + e.message; }
await tab.waitForTimeout(300);
const tabId = await sw.evaluate(async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id);
out.stream = await sw.evaluate((id) => self.tryStream(id), tabId);
if (out.stream.ok) out.frames = await sw.evaluate((id) => self.recordFrames(id, 8, 250), tabId).catch((e) => "error: " + e.message);
// after navigation, is the grant gone?
await tab.goto(`http://foreign.test:${PORT}/other`); await tab.waitForTimeout(300);
out.afterNavigation = await sw.evaluate((id) => self.tryStream(id), tabId);
console.log(JSON.stringify(out, null, 2));
await context.close(); server.close();
