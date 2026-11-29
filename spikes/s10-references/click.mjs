import { chromium } from "../../packages/e2e/node_modules/playwright-core/index.mjs";
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const EXT = join(here, "ext2");
const CHROME = process.env.CHROME_PATH ?? join(homedir(), "Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing");
const server = createServer((_, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end("<!doctype html><body style='height:2000px'><p>page</p>"); }).listen(4798, "127.0.0.1");
for (const headless of [true]) {
  const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), "pek-s10c-")), {
    executablePath: CHROME, headless, viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, "--host-resolver-rules=MAP foreign.test 127.0.0.1"],
  });
  const page = context.pages()[0] ?? (await context.newPage());
  for (const v of ["radius", "overflow", "framecorner"]) {
    await page.goto(`http://foreign.test:4798/?v=${v}`);
    await page.waitForTimeout(800);
    const frame = page.frames().find((f) => f.url().includes("panel.html"));
    await page.mouse.click(400 + 20 + 60, 100 + 20 + 30);
    await page.waitForTimeout(300);
    console.log(`headless=${headless} variant=${v}: ${JSON.stringify(await frame?.evaluate(() => window.clicks))}`);
  }
  await context.close();
}
server.close();
