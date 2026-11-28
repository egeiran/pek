// Debug helper: load the S1 extension, open a URL, ⌥-click the given selectors and dump
// everything (chains, console errors, page errors). Downloads go to a temp dir, not ~/Downloads.
//   node probe-url.mjs http://localhost:3000/ "h1" "main a"
import { chromium } from "playwright-core";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const CHROME =
  process.env.CHROME_PATH ??
  join(homedir(), "Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing");
const EXT = join(here, "extension");
const [url, ...selectors] = process.argv.slice(2);

const profile = mkdtempSync(join(tmpdir(), "pek-s1-probe-"));
const context = await chromium.launchPersistentContext(profile, {
  executablePath: CHROME,
  headless: false,
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
});
try {
  const sw = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  const page = context.pages()[0] ?? (await context.newPage());
  page.on("console", (m) => (m.type() === "error" || m.text().includes("pek")) && console.log(`  [console.${m.type()}] ${m.text().slice(0, 300)}`));
  page.on("pageerror", (e) => console.log(`  [pageerror] ${e.message}`));
  page.on("download", (d) => console.log(`  [download] ${d.suggestedFilename()} (temp dir, discarded)`));
  await page.goto(url, { waitUntil: "networkidle" });
  const hydrated = await page
    .waitForFunction(() => [...document.querySelectorAll("body *")].some((el) => Object.keys(el).some((k) => k.startsWith("__reactFiber$"))), null, { timeout: 15000 })
    .then(() => true, () => false);
  console.log("hydrated (fiber keys present):", hydrated);
  for (const sel of selectors) {
    const before = await sw.evaluate(() => self.__pekS1Results.length);
    const el = await page.$(sel);
    if (!el) {
      console.log(`\n${sel}: (no element)`);
      continue;
    }
    await el.click({ modifiers: ["Alt"] });
    await page.waitForTimeout(700);
    const recs = await sw.evaluate(() => self.__pekS1Results);
    console.log(`\n${sel}:`);
    if (recs.length === before) {
      console.log("  NO RESULT from extension");
      continue;
    }
    const rec = recs.at(-1);
    console.log(`  target <${rec.target.tag}> "${rec.target.text}"`);
    console.log(`  componentChain: ${rec.componentChain.join(" > ") || "(empty)"}`);
    const raw = [];
    for (const e of [...rec.result.entries].reverse()) {
      const label = e.env === "client" ? e.name : `${e.name}[${e.env}]`;
      if (raw.at(-1) !== label) raw.push(label);
    }
    console.log(`  raw: ${raw.join(" > ")}`);
  }
} finally {
  await context.close();
  rmSync(profile, { recursive: true, force: true });
}
