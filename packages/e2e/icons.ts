// Pek's toolbar and extension icons, drawn from the SVG sources with Chrome for Testing (already here for e2e).
// The PNGs are checked in, so building the extension never needs Chrome. Run after changing an SVG:
//
//   pnpm --filter e2e icons
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { findChrome } from "./chrome.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const ASSETS = join(ROOT, "packages/extension/assets");
const OUT = join(ROOT, "packages/extension/public/icon");
// WXT finds public/icon/<size>.png and puts them in the manifest. The small mark is drawn for the small sizes.
const SIZES: [number, string][] = [
  [16, "icon-small.svg"],
  [32, "icon-small.svg"],
  [48, "icon.svg"],
  [128, "icon.svg"],
];

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: findChrome(), headless: true });
try {
  for (const [size, source] of SIZES) {
    const svg = readFileSync(join(ASSETS, source), "utf8");
    // A fresh page per size, larger than the icon: a 128 px viewport is below Chrome's smallest window and came out
    // tiled (30.11). The clip takes the icon from the top-left corner.
    const page = await browser.newPage({ deviceScaleFactor: 1, viewport: { width: 512, height: 512 } });
    await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
    await page.screenshot({ path: join(OUT, `${size}.png`), omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
    await page.close();
    console.log(`  ${size}.png ← ${source}`);
  }
} finally {
  await browser.close();
}
