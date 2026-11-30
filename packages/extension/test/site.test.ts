// The landing page in docs/ (GitHub Pages): static, nothing from other hosts, and Pek's own tokens.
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
  });

  it("runs no scripts, loads nothing from other hosts, and says so in its CSP", () => {
    expect(html).not.toMatch(/<script/i);
    expect(html).toContain(`content="default-src 'none'; img-src 'self'; style-src 'self'`);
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
