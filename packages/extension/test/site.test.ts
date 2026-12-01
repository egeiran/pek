// The landing page in docs/ (GitHub Pages): static, one small script of its own, nothing from other hosts, and Pek's
// own tokens and fonts.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const docs = join(process.cwd(), "../../docs");
const html = readFileSync(join(docs, "index.html"), "utf8");
const version = (JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8")) as { version: string }).version;

describe("landing page", () => {
  it("uses the same tokens and components as the extension (copies, kept equal)", () => {
    for (const file of ["tokens.css", "components.css"]) {
      expect(readFileSync(join(docs, file), "utf8"), file).toBe(readFileSync(join(process.cwd(), "lib/ui", file), "utf8"));
    }
    for (const font of ["syne.woff2", "schibsted-grotesk.woff2", "jetbrains-mono.woff2"]) {
      expect(readFileSync(join(docs, "fonts", font)).equals(readFileSync(join(process.cwd(), "public/fonts", font))), font).toBe(true);
    }
  });

  it("runs only its own demo script, has no inline styles, loads nothing from other hosts, and says so in its CSP", () => {
    // One script, from the page's own folder, with nothing inline and no on…= handlers (script-src 'self' blocks both).
    expect([...html.matchAll(/<script\b[^>]*>[^<]*<\/script>/gi)].map((m) => m[0])).toEqual(['<script src="demo.js" defer></script>']);
    expect(html.match(/<script\b/gi)).toHaveLength(1);
    expect(html).not.toMatch(/\son[a-z]+=/i);
    // It only says whether ⌥ is down: no network, no markup.
    expect(readFileSync(join(docs, "demo.js"), "utf8")).not.toMatch(/fetch|XMLHttpRequest|WebSocket|import\(|innerHTML|outerHTML|insertAdjacent|document\.write/);
    // style-src 'self' blocks style="" attributes: everything is in site.css.
    expect(html).not.toMatch(/\sstyle=/i);
    expect(html).toContain(`content="default-src 'none'; script-src 'self'; img-src 'self'; style-src 'self'; font-src 'self'`);
    for (const [, attr, value] of html.matchAll(/\b(src|href)="([^"]+)"/g)) {
      if (value?.startsWith("https://")) {
        expect(value, attr).toMatch(/^https:\/\/github\.com\/egeiran\/pek(\/|#|$)/);
      } else if (value && !value.startsWith("#")) {
        expect(existsSync(join(docs, value)), `${attr}=${value}`).toBe(true);
      }
    }
  });

  it("names the current version", () => {
    expect(html).toContain(`Pek ${version}`);
  });
});
