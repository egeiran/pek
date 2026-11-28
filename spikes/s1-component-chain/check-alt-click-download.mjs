// Does ⌥+click on a LINK trigger Chrome's "download link" when the S1 extension is active?
// And what happens in a tab that was already open before the extension was loaded?
//   node check-alt-click-download.mjs
import { chromium } from "playwright-core";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const CHROME =
  process.env.CHROME_PATH ??
  join(homedir(), "Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing");
const EXT = join(here, "extension");

const server = createServer((req, res) => {
  res.writeHead(200, { "content-type": "text/html" });
  res.end(req.url === "/" ? '<!doctype html><a id="l" href="/target">en lenke</a>' : "<!doctype html>target");
}).listen(4760, "127.0.0.1");

async function trial(withExtension) {
  const profile = mkdtempSync(join(tmpdir(), "pek-s1-dl-"));
  const args = withExtension ? [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] : [];
  const context = await chromium.launchPersistentContext(profile, { executablePath: CHROME, headless: false, acceptDownloads: true, args });
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    await page.goto("http://127.0.0.1:4760/");
    let downloaded = false;
    page.on("download", () => (downloaded = true));
    const logs = [];
    page.on("console", (m) => m.text().includes("[pek-s1]") && logs.push(m.text().slice(0, 80)));
    await page.click("#l", { modifiers: ["Alt"] });
    await page.waitForTimeout(1500);
    return { withExtension, downloaded, navigatedTo: page.url(), pekLogs: logs.length };
  } finally {
    await context.close();
    rmSync(profile, { recursive: true, force: true });
  }
}

console.log(JSON.stringify(await trial(false)));
console.log(JSON.stringify(await trial(true)));
server.close();
