// Renders promo.html to video, frame by frame, so nothing depends on how fast the machine is.
//
//   node promo/render.mjs                    # promo/out/pek-promo.mp4 (60 fps, motion blur, with sound if audio.py has run)
//   node promo/render.mjs --stills 3.5,8,20  # promo/out/still-<t>.png, to look at single moments
//   node promo/render.mjs --sfx              # promo/out/sfx.json, the sound cues for audio.py
//
// Options: --fps 60, --sub 6 (subframes blended per frame: motion blur), --workers 4, --format jpeg|png,
//          --from 0 --to 30, --out <file>, --silent.
// Needs Chromium through Playwright and ffmpeg on PATH.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "out");
mkdirSync(OUT, { recursive: true });

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const has = (name) => args.includes(`--${name}`);

const FPS = Number(opt("fps", 60));
const SUB = Number(opt("sub", 6));
const WORKERS = Number(opt("workers", 4));
const FORMAT = opt("format", "jpeg"); // jpeg is a third faster to capture than png; at quality 96 it does not show after blending
const SHUTTER = 0.5; // of a frame: 180°

async function openPage(browser) {
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.error("page error:", e.message));
  await page.goto(pathToFileURL(join(HERE, "promo.html")).href);
  await page.waitForFunction(() => window.__ready === true || window.__error, null, { timeout: 30000 });
  const error = await page.evaluate(() => window.__error);
  if (error) throw new Error(error);
  const cdp = await context.newCDPSession(page);
  const shot = async (t, format = "png") => {
    await page.evaluate((tt) => window.__seek(tt), t);
    const { data } = await cdp.send("Page.captureScreenshot", { format, optimizeForSpeed: true, ...(format === "jpeg" ? { quality: 96 } : {}) });
    return Buffer.from(data, "base64");
  };
  return { page, shot };
}

function ffmpeg(argv) {
  const p = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...argv], { stdio: ["pipe", "inherit", "inherit"] });
  const done = new Promise((resolve, reject) => p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}`)))));
  return { stdin: p.stdin, done };
}

const write = (stream, buf) => new Promise((resolve) => (stream.write(buf) ? resolve() : stream.once("drain", resolve)));

const browser = await chromium.launch({ args: ["--force-color-profile=srgb", "--disable-lcd-text", "--font-render-hinting=none"] });
try {
  if (has("stills")) {
    const { shot } = await openPage(browser);
    for (const t of opt("stills", "0").split(",").map(Number)) {
      const file = join(OUT, `still-${t.toFixed(2)}.png`);
      writeFileSync(file, await shot(t));
      console.log(file);
    }
  } else if (has("sfx")) {
    const { page } = await openPage(browser);
    const sfx = await page.evaluate(() => ({ duration: window.__DUR, cues: window.__SFX }));
    writeFileSync(join(OUT, "sfx.json"), JSON.stringify(sfx, null, 1));
    console.log(`${sfx.cues.length} cues → ${join(OUT, "sfx.json")}`);
  } else {
    const dur = await (async () => {
      const { page } = await openPage(browser);
      const d = await page.evaluate(() => window.__DUR);
      await page.context().close();
      return d;
    })();
    const from = Number(opt("from", 0)), to = Number(opt("to", dur));
    const first = Math.round(from * FPS), last = Math.round(to * FPS); // [first, last)
    const total = last - first;
    const chunk = Math.ceil(total / WORKERS);
    const parts = join(OUT, "parts");
    rmSync(parts, { recursive: true, force: true });
    mkdirSync(parts, { recursive: true });
    const started = Date.now();
    let doneFrames = 0;
    const tick = setInterval(() => {
      const s = (Date.now() - started) / 1000;
      process.stdout.write(`\r  ${doneFrames}/${total} frames · ${s.toFixed(0)} s · ${(doneFrames / Math.max(s, 0.001)).toFixed(1)} fps   `);
    }, 1000);
    const files = [];
    await Promise.all(
      [...Array(WORKERS)].map(async (_, w) => {
        const a = first + w * chunk, b = Math.min(last, a + chunk);
        if (a >= b) return;
        const file = join(parts, `part-${String(w).padStart(2, "0")}.mkv`);
        files[w] = file;
        const { shot } = await openPage(browser);
        // subframes in, one blended frame out: tmix averages each group of SUB, select keeps the last of the group
        const ff = ffmpeg([
          "-f", "image2pipe", "-framerate", String(FPS * SUB), "-c:v", FORMAT === "jpeg" ? "mjpeg" : "png", "-i", "-",
          "-vf", SUB > 1 ? `tmix=frames=${SUB},select='eq(mod(n\\,${SUB})\\,${SUB - 1})',setpts=N/${FPS}/TB` : "null",
          "-r", String(FPS), "-c:v", "libx264", "-preset", "veryfast", "-qp", "4", "-pix_fmt", "yuv444p", file,
        ]);
        for (let f = a; f < b; f++) {
          for (let k = 0; k < SUB; k++) {
            const t = Math.max(0, f / FPS + ((k - (SUB - 1) / 2) * SHUTTER) / (FPS * SUB));
            await write(ff.stdin, await shot(t, FORMAT));
          }
          doneFrames++;
        }
        ff.stdin.end();
        await ff.done;
      }),
    );
    clearInterval(tick);
    console.log(`\n  rendered ${total} frames in ${((Date.now() - started) / 1000).toFixed(0)} s`);
    const list = join(parts, "list.txt");
    writeFileSync(list, files.filter(Boolean).map((f) => `file '${f}'`).join("\n"));
    const out = opt("out", join(OUT, "pek-promo.mp4"));
    const audio = join(OUT, "soundtrack.wav");
    const withAudio = existsSync(audio) && !has("silent");
    const ff = ffmpeg([
      "-f", "concat", "-safe", "0", "-i", list,
      ...(withAudio ? ["-i", audio] : []),
      "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-pix_fmt", "yuv420p", "-profile:v", "high", "-movflags", "+faststart",
      ...(withAudio ? ["-c:a", "aac", "-b:a", "256k", "-shortest"] : []),
      out,
    ]);
    ff.stdin.end();
    await ff.done;
    console.log(`  → ${out}${withAudio ? " (with sound)" : " (no sound)"}`);
  }
} finally {
  await browser.close();
}
