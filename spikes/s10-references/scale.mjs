// Does Playwright's deviceScaleFactor emulation double the scale inside an extension iframe?
import { chromium } from "../../packages/e2e/node_modules/playwright-core/index.mjs";
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const EXT = join(here, "ext2");
const CHROME = process.env.CHROME_PATH ?? join(homedir(), "Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing");
const server = createServer((_, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end("<!doctype html><p>page</p>"); }).listen(4799, "127.0.0.1");
for (const options of [{ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 }, { viewport: null }]) {
  const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), "pek-s10s-")), {
    executablePath: CHROME, headless: true, ...options,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, "--host-resolver-rules=MAP foreign.test 127.0.0.1"],
  });
  const page = context.pages()[0] ?? (await context.newPage());
  await page.goto("http://foreign.test:4799/?v=plain");
  await page.waitForTimeout(800);
  const frame = page.frames().find((f) => f.url().includes("panel.html"));
  const inner = await frame?.evaluate(() => ({ innerWidth, dpr: devicePixelRatio }));
  const outer = await page.evaluate(() => ({ dpr: devicePixelRatio }));
  console.log(`${options.deviceScaleFactor ? "emulated DSF 2" : "no emulation"}: iframe element 300 px wide; inside innerWidth=${inner?.innerWidth} dpr=${inner?.dpr}; page dpr=${outer.dpr}`);
  await context.close();
}
server.close();
