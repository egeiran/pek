// S6 runner: captureVisibleTab + crop on a real Retina display (headed, no viewport emulation).
//   node run.mjs
import { chromium } from "playwright-core";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const CHROME =
  process.env.CHROME_PATH ??
  join(homedir(), "Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing");
const EXT = join(here, "extension");
const EXT_NOPERM = join(here, "ext-nopermission");
const MARGIN = 24;

const html = readFileSync(join(here, "page/index.html"));
const pageServer = createServer((_, res) => {
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(html);
}).listen(4750, "127.0.0.1");

const profile = mkdtempSync(join(tmpdir(), "pek-s6-"));
const context = await chromium.launchPersistentContext(profile, {
  executablePath: CHROME,
  headless: false,
  viewport: null, // IMPORTANT: no Playwright emulation, so devicePixelRatio is the display's real one
  args: [`--disable-extensions-except=${EXT},${EXT_NOPERM}`, `--load-extension=${EXT},${EXT_NOPERM}`, "--window-size=1200,900"],
});

let allOk = true;
const expectEq = (label, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  allOk &&= ok;
  console.log(`  ${ok ? "OK " : "BAD"} ${label}: ${JSON.stringify(actual)}${ok ? "" : ` (expected ${JSON.stringify(expected)})`}`);
};

try {
  while (context.serviceWorkers().length < 2) await context.waitForEvent("serviceworker");
  const sws = {};
  for (const sw of context.serviceWorkers()) sws[await sw.evaluate(() => chrome.runtime.getManifest().name)] = sw;
  const main = Object.entries(sws).find(([n]) => n.includes("capture + crop"))[1];
  const noperm = Object.entries(sws).find(([n]) => n.includes("page only"))[1];

  const page = context.pages()[0] ?? (await context.newPage());
  await page.goto("http://127.0.0.1:4750/");
  await page.bringToFront();
  await page.waitForTimeout(500);

  async function crop(selector) {
    await page.waitForTimeout(600); // captureVisibleTab is rate-limited to 2 calls/s
    return page.evaluate(
      (sel) =>
        new Promise((resolve) => {
          window.addEventListener("message", function h(e) {
            if (e.data?.__s6 === "result") {
              window.removeEventListener("message", h);
              resolve(e.data.result);
            }
          });
          window.postMessage({ __s6: "crop", selector: sel }, location.origin);
        }),
      selector,
    );
  }

  function report(name, r, expectW, expectH) {
    if (r.error) {
      allOk = false;
      console.log(`\nBAD ${name}: ${r.error}`);
      return;
    }
    const file = join(here, "out", `${name}.png`);
    writeFileSync(file, Buffer.from(r.pngBase64, "base64"));
    console.log(`\n${name}  → out/${name}.png`);
    console.log(`  viewport ${r.viewport.width}×${r.viewport.height} CSS px (clientWidth ${r.viewport.clientWidth}), devicePixelRatio ${r.viewport.dpr}, scrollY ${r.viewport.scrollY}`);
    console.log(`  capture ${r.capture.width}×${r.capture.height} px, scale ${r.scale}`);
    expectEq("crop size", [r.crop.width, r.crop.height], [expectW, expectH]);
    expectEq("border top-left pixel is red", r.probes.borderTopLeft, [255, 0, 0]);
    if (r.probes.outsideBorder) expectEq("pixel just outside border is white", r.probes.outsideBorder, [255, 255, 255]);
    const dark = r.probes.hairlineRedChannel.filter((v) => v < 64).length;
    console.log(`  hairline R-channel across 0.5px line: [${r.probes.hairlineRedChannel.join(", ")}] → ${dark} dark px`);
    return r;
  }

  // A: real DPR, element at a non-zero scroll offset.
  const a = await crop("#target");
  const s = a.scale;
  report("A-target-native-dpr", a, Math.round((200 + 2 * MARGIN) * s), Math.round((100 + 2 * MARGIN) * s));
  expectEq("devicePixelRatio is 2 (Retina, not emulated)", a.viewport.dpr, 2);
  expectEq("capture width = innerWidth × dpr", a.capture.width, a.viewport.width * a.viewport.dpr);
  expectEq("scrollY > 0", a.viewport.scrollY > 0, true);
  expectEq("hairline is exactly 1 device px", a.probes.hairlineRedChannel.filter((v) => v < 64).length, 1);

  // B: element 4px from the left edge → left margin clamps to 4px.
  const b = await crop("#edge");
  report("B-edge-clamped", b, Math.round((4 + 200 + MARGIN) * b.scale), Math.round((100 + 2 * MARGIN) * b.scale));

  // C: page zoom 125% → devicePixelRatio 2.5; measured scale must follow.
  await main.evaluate(() => self.setZoom(1.25));
  await page.waitForTimeout(500);
  const c = await crop("#target");
  report("C-zoom-125", c, Math.round((200 + 2 * MARGIN) * c.scale), Math.round((100 + 2 * MARGIN) * c.scale));
  expectEq("zoomed devicePixelRatio", c.viewport.dpr, 2.5);
  expectEq("measured scale tracks zoom (≈2.5)", Math.abs(c.scale - 2.5) < 0.02, true);
  await main.evaluate(() => self.setZoom(1));

  // D: which permission does captureVisibleTab need? Host permission for the page only:
  await page.waitForTimeout(600);
  const d = await noperm.evaluate(() => self.tryCapture());
  console.log(`\nD host_permissions for the page only (no <all_urls>, no activeTab): ${JSON.stringify(d)}`);
} finally {
  await context.close();
  rmSync(profile, { recursive: true, force: true });
  pageServer.close();
}

console.log(`\nS6: ${allOk ? "GREEN" : "RED"}`);
process.exit(allOk ? 0 : 1);
