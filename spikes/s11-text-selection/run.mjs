// S11 – can Pek build a text selection itself from trusted pointer coordinates (#29)?
// Kast-script. Kjør: node spikes/s11-text-selection/run.mjs (Chrome for Testing fra Playwright-cachen, ingen nett).
import { chromium } from "../../packages/e2e/node_modules/playwright-core/index.mjs";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const cache = join(homedir(), "Library/Caches/ms-playwright");
  for (const build of readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1]))) {
    for (const arch of ["chrome-mac-arm64", "chrome-mac"]) {
      const path = join(cache, build, arch, "Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing");
      if (existsSync(path)) return path;
    }
  }
  throw new Error("no chrome");
}

const PAGE = `<!doctype html><html><body style="font:20px/1.5 system-ui;margin:40px">
<p id="p1">Velg bønner, maling og hvor ofte du vil ha dem. Vi brenner hver tirsdag.</p>
<p id="p2">Første avsnitt slutter her. <a id="link" href="https://example.invalid/x">En lenke med tekst</a> og mer tekst etter.</p>
<p id="none" style="user-select:none">Denne teksten kan ikke markeres.</p>
<button id="btn">Knapp med tekst</button>
<div style="height:120px"></div>
<div id="host"></div>
<script>
  window.log = [];
  // An overlay host like Pek's: fixed, full screen, pointer-events none, in a shadow root.
  const host = document.getElementById("host");
  host.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483647";
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = '<div style="position:absolute;left:30px;top:30px;width:600px;height:200px;background:rgba(217,255,99,.2)"></div>';
  for (const t of ["pointerdown","mousedown","pointerup","mouseup","click","dragstart","selectstart"]) {
    document.addEventListener(t, (e) => window.log.push("page:" + t), false);
  }
  window.mode = true;
  for (const t of ["pointerdown","mousedown","pointerup","mouseup","click","dragstart","selectstart","contextmenu"]) {
    window.addEventListener(t, (e) => { if (!window.mode) return; e.preventDefault(); e.stopImmediatePropagation(); }, true);
  }
  function caret(x, y) {
    if (document.caretPositionFromPoint) {
      const p = document.caretPositionFromPoint(x, y);
      return p && { node: p.offsetNode, offset: p.offset, api: "position" };
    }
    const r = document.caretRangeFromPoint(x, y);
    return r && { node: r.startContainer, offset: r.startOffset, api: "range" };
  }
  window.onText = (x, y) => {
    const c = caret(x, y);
    if (!c || c.node.nodeType !== 3) return { text: false, reason: c ? "not-text-node:" + c.node.nodeName : "null" };
    const len = c.node.data.length;
    for (const off of [c.offset - 1, c.offset]) {
      if (off < 0 || off >= len) continue;
      const r = document.createRange(); r.setStart(c.node, off); r.setEnd(c.node, off + 1);
      for (const rect of r.getClientRects()) if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return { text: true, api: c.api };
    }
    return { text: false, reason: "outside-glyph" };
  };
  window.between = (x1, y1, x2, y2) => {
    const a = caret(x1, y1), b = caret(x2, y2);
    if (!a || !b) return null;
    const r = document.createRange();
    r.setStart(a.node, a.offset); r.collapse(true);
    const r2 = document.createRange(); r2.setStart(b.node, b.offset); r2.collapse(true);
    if (r.compareBoundaryPoints(Range.START_TO_START, r2) <= 0) { r.setEnd(b.node, b.offset); } else { r.setStart(b.node, b.offset); r.setEnd(a.node, a.offset); }
    return { text: r.toString(), rects: r.getClientRects().length, ancestor: r.commonAncestorContainer.nodeName + "#" + (r.commonAncestorContainer.id || r.commonAncestorContainer.parentElement?.id) };
  };
</script></body></html>`;

const browser = await chromium.launch({ executablePath: findChrome(), headless: true });
const page = await browser.newPage();
await page.route("https://spike.test/", (route) => route.fulfill({ contentType: "text/html", body: PAGE }));
await page.goto("https://spike.test/");
const box = async (sel) => page.locator(sel).boundingBox();
const out = {};
out.version = browser.version();
out.hasCaretPosition = await page.evaluate(() => typeof document.caretPositionFromPoint === "function");

const p1 = await box("#p1");
out.onTextWord = await page.evaluate(([x, y]) => window.onText(x, y), [p1.x + 30, p1.y + p1.height / 2]);
out.onTextEmpty = await page.evaluate(([x, y]) => window.onText(x, y), [p1.x + p1.width + 200, p1.y + 200]);
out.onTextRightOfLine = await page.evaluate(([x, y]) => window.onText(x, y), [900, p1.y + p1.height / 2]);
const none = await box("#none");
out.onTextUserSelectNone = await page.evaluate(([x, y]) => window.onText(x, y), [none.x + 30, none.y + none.height / 2]);
const btn = await box("#btn");
out.onTextButton = await page.evaluate(([x, y]) => window.onText(x, y), [btn.x + btn.width / 2, btn.y + btn.height / 2]);

// A real drag over #p1 under the overlay, with mousedown cancelled.
await page.mouse.move(p1.x + 10, p1.y + p1.height / 2);
await page.mouse.down();
await page.mouse.move(p1.x + 150, p1.y + p1.height / 2, { steps: 5 });
await page.mouse.up();
out.dragP1 = await page.evaluate(([x1, y1, x2, y2]) => window.between(x1, y1, x2, y2), [p1.x + 10, p1.y + p1.height / 2, p1.x + 150, p1.y + p1.height / 2]);
out.nativeSelectionAfterDrag = await page.evaluate(() => String(getSelection()));
out.pageEventsAfterDrag = await page.evaluate(() => window.log.splice(0));

// Drag starting on a link.
const link = await box("#link");
await page.mouse.move(link.x + 5, link.y + link.height / 2);
await page.mouse.down();
await page.mouse.move(link.x + 80, link.y + link.height / 2, { steps: 5 });
await page.mouse.up();
out.dragLink = await page.evaluate(([x1, y1, x2, y2]) => window.between(x1, y1, x2, y2), [link.x + 5, link.y + link.height / 2, link.x + 80, link.y + link.height / 2]);
out.pageEventsAfterLinkDrag = await page.evaluate(() => window.log.splice(0));
out.urlAfter = page.url();

// Across two paragraphs, backwards.
const p2 = await box("#p2");
out.across = await page.evaluate(([x1, y1, x2, y2]) => window.between(x1, y1, x2, y2), [p2.x + 60, p2.y + p2.height / 2, p1.x + 200, p1.y + p1.height / 2]);

// Outside the mode: native selection by drag still works, and an ⌥-press with mousedown cancelled keeps it.
await page.evaluate(() => { window.mode = false; });
await page.mouse.move(p1.x + 10, p1.y + p1.height / 2);
await page.mouse.down();
await page.mouse.move(p1.x + 150, p1.y + p1.height / 2, { steps: 5 });
await page.mouse.up();
out.nativeOutsideMode = await page.evaluate(() => String(getSelection()));
await page.evaluate(() => {
  window.addEventListener("mousedown", (e) => { if (e.altKey) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  window.addEventListener("pointerdown", (e) => { if (e.altKey) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
});
await page.keyboard.down("Alt");
await page.mouse.click(p1.x + 60, p1.y + p1.height / 2);
await page.keyboard.up("Alt");
out.selectionAfterAltClick = await page.evaluate(() => String(getSelection()));

console.log(JSON.stringify(out, null, 2));
await browser.close();
