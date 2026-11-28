// S1 runner: loads the extension in Chrome for Testing, ⌥-clicks three elements on the
// fixture (localhost:3000) and, with S1_PROD_URL set, a few on a production site, and prints the chains the
// extension's MAIN-world script produced.
//
//   pnpm --dir app dev        # in another terminal (fixture on :3000)
//   node run.mjs            (S1_PROD_URL=https://… also probes a production site)
import { chromium } from "playwright-core";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const PROD_URL = process.env.S1_PROD_URL ?? "";

const here = dirname(fileURLToPath(import.meta.url));
const CHROME =
  process.env.CHROME_PATH ??
  join(
    homedir(),
    "Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
  );
const EXT = join(here, "extension");
const FIXTURE = "http://localhost:3000/";

const LOCAL_TARGETS = [
  { selector: '[data-testid="nav-Priser"]', expect: ["RootLayout", "Header", "NavMenu", "NavButton"] },
  { selector: '[data-testid="buy-Pro"]', expect: ["RootLayout", "HomePage", "ProductList", "ProductCard"] },
  { selector: "footer p.copyright", expect: ["RootLayout", "HomePage", "Footer"] },
];
const PROD_TARGETS = ["header a", "h1", "main a, main button", "footer"];

// Outer → inner, consecutive duplicates collapsed (memo(forwardRef(X)) yields X twice).
function toChain(entries, { serverMark = true } = {}) {
  const out = [];
  for (const e of [...entries].reverse()) {
    const label = serverMark && e.env !== "client" ? `${e.name}[${e.env}]` : e.name;
    if (out.at(-1) !== label) out.push(label);
  }
  return out;
}

async function main() {
  const res = await fetch(FIXTURE).catch(() => null);
  if (!res?.ok) throw new Error(`Fixture not running on ${FIXTURE} – start it with: pnpm --dir app dev`);

  const profile = mkdtempSync(join(tmpdir(), "pek-s1-"));
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: CHROME,
    headless: false,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  try {
    const sw = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
    const page = context.pages()[0] ?? (await context.newPage());
    console.log("Chrome:", context.browser()?.version() ?? "(persistent context)", "| UA:", await page.evaluate(() => navigator.userAgent).catch(() => "?"));

    async function altClick(selector) {
      const before = await sw.evaluate(() => self.__pekS1Results.length);
      await page.click(selector, { modifiers: ["Alt"] });
      await page.waitForTimeout(50);
      for (let i = 0; i < 40; i++) {
        const recs = await sw.evaluate(() => self.__pekS1Results);
        if (recs.length > before) return recs.at(-1);
        await page.waitForTimeout(50);
      }
      throw new Error(`No chain received for ${selector}`);
    }

    await page.goto(FIXTURE);
    // Harness only: wait for hydration so a click is meaningful. The extension itself reads on click.
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-testid="nav-Priser"]');
      return el && Object.keys(el).some((k) => k.startsWith("__reactFiber$"));
    });
    const nextVersion = await page.evaluate(() => window.next?.version ?? null);
    const reactVersion = JSON.parse(readFileSync(join(here, "app/node_modules/react/package.json"), "utf8")).version;
    console.log(`Fixture: next ${nextVersion} (from page), react ${reactVersion} (installed), dev mode`);

    console.log("\n=== Local fixture (localhost:3000) ===");
    let allOk = true;
    for (const t of LOCAL_TARGETS) {
      const rec = await altClick(t.selector);
      const full = toChain(rec.result.entries);
      const ok = JSON.stringify(rec.componentChain) === JSON.stringify(t.expect);
      allOk &&= ok;
      console.log(`\n${ok ? "OK " : "BAD"} ${t.selector}`);
      console.log("  expected:                    ", t.expect.join(" > "));
      console.log("  componentChain (extension):  ", rec.componentChain.join(" > ") || "(empty)");
      console.log("  raw chain (outer→inner):     ", full.join(" > "));
      console.log("  client fibers only (no _debugInfo):", toChain(rec.result.entries.filter((e) => e.env === "client")).filter((n) => t.expect.includes(n)).join(" > ") || "(none of the expected)");
    }
    console.log(`\nLocal result: ${allOk ? "GREEN" : "RED"}`);

    if (PROD_URL) {
      console.log(`\n=== Production (${PROD_URL}) – informational ===`);
      try {
        await page.goto(PROD_URL, { waitUntil: "networkidle", timeout: 30000 });
        const reactOnPage = await page.evaluate(() =>
          [...document.querySelectorAll("body *")].some((el) => Object.keys(el).some((k) => k.startsWith("__reactFiber$"))),
        );
        console.log("React fibers present:", reactOnPage);
        for (const sel of PROD_TARGETS) {
          const exists = await page.$(sel);
          if (!exists) {
            console.log(`  ${sel}: (no element)`);
            continue;
          }
          const rec = await altClick(sel).catch((e) => ({ error: e.message }));
          if (rec.error) console.log(`  ${sel}: ${rec.error}`);
          else
            console.log(
              `  ${sel} <${rec.target.tag}> "${rec.target.text}"\n    componentChain: ${rec.componentChain.join(" > ") || "(empty)"}\n    raw: ${toChain(rec.result.entries).join(" > ") || "(empty)"}`,
            );
        }
      } catch (e) {
        console.log(`Could not load ${PROD_URL}:`, e.message);
      }
    }
  } finally {
    await context.close();
    rmSync(profile, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
