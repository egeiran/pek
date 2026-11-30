// Pek's design tokens and shared components (#26): one source, colours that agree with their rgb triplets,
// sizes that agree with the code that places panels, and no stray colours in the components' CSS.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SIZES } from "@/lib/ui/sizes";
import { pageSurface } from "@/lib/ui/use-look";
import { daemonProblemAfter } from "@/lib/status";
import { plainText, Rich } from "@/lib/ui/rich";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
const tokens = read("lib/ui/tokens.css");

/** The declarations of each rule in tokens.css, by selector. */
function blocks(css: string): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>();
  for (const match of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const vars = new Map<string, string>();
    for (const decl of (match[2] ?? "").matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) vars.set(decl[1] ?? "", (decl[2] ?? "").trim());
    out.set((match[1] ?? "").trim().replace(/\s+/g, " "), vars);
  }
  return out;
}

const hexToRgb = (hex: string) => {
  const n = Number.parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
};

describe("tokens", () => {
  const all = blocks(tokens);

  it("gives every colour with an -rgb twin the same value in both, in every look", () => {
    for (const [selector, vars] of all) {
      for (const [name, value] of vars) {
        const twin = vars.get(`${name}-rgb`);
        if (twin === undefined || !/^#[0-9a-f]{6}$/i.test(value)) continue;
        expect(twin, `${name} in ${selector}`).toBe(hexToRgb(value));
      }
    }
  });

  it("has the light glass work on the root itself and on a panel, and override what it recolours", () => {
    const light = [...all.entries()].find(([selector]) => selector.includes('[data-surface="light"]'));
    expect(light?.[0]).toContain('.pek-layer[data-theme="auto"][data-surface="light"]');
    expect(light?.[0]).toContain('.pek-layer[data-theme="auto"] [data-surface="light"]');
    for (const name of ["--ok", "--warn", "--danger"]) expect(light?.[1].has(`${name}-rgb`), name).toBe(true);
  });

  it("defines the scales once, in the base block", () => {
    const base = all.get(".pek-layer");
    for (const name of ["--space-4", "--radius-md", "--radius-pill", "--fs-base", "--control", "--dur-fast", "--ease-out", "--ground"]) {
      expect(base?.has(name), name).toBe(true);
    }
  });

  it("agrees with the sizes the code places panels by", () => {
    const style = read("entrypoints/content/style.css");
    const width = (selector: string) => new RegExp(`${selector.replace(/[.[\]]/g, "\\$&")} \\{[^}]*?\\bwidth: (\\d+)px`).exec(style)?.[1];
    expect(Number(width(".pek-dot"))).toBe(SIZES.dot);
    expect(Number(width(".pek-card"))).toBe(SIZES.cardWidth);
    expect(Number(width(".pek-loose__list"))).toBe(SIZES.listWidth);
  });

  it("keeps literal colours out of the components (only tokens), apart from the few that are not Pek's", () => {
    for (const file of ["lib/ui/components.css", "entrypoints/content/style.css", "entrypoints/content/refs.css", "entrypoints/bank/bank.css", "entrypoints/options/style.css"]) {
      // Masks use black as «opaque», not as a colour.
      const css = read(file).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^.*mask.*$/gm, "");
      const literals = [...css.matchAll(/#[0-9a-f]{3,8}\b|rgba?\(\s*\d/gi)].map((m) => m[0]);
      // The settings page draws a light and a dark *page* behind its look previews; the locked library has no tokens.
      const allowed = file === "entrypoints/options/style.css" ? 4 : file === "entrypoints/bank/bank.css" ? 1 : 0;
      expect(literals.length, `${file}: ${literals.join(" ")}`).toBeLessThanOrEqual(allowed);
    }
  });
});

describe("Pek's own pages", () => {
  it("are dark with «Alltid mørkt», and follow the system with «Følger siden»", () => {
    expect(pageSurface("dark", false)).toBe("dark");
    expect(pageSurface("auto", false)).toBe("light");
    expect(pageSurface("auto", true)).toBe("dark");
  });
});

describe("the daemon warning on the rail", () => {
  it("comes with a failed call that means no daemon, goes with one that works, and ignores other errors", () => {
    expect(daemonProblemAfter(null, { ok: false, error: "daemon_down" })).toBe("daemon_down");
    expect(daemonProblemAfter(null, { ok: false, error: "bad_token" })).toBe("bad_token");
    expect(daemonProblemAfter("daemon_down", { ok: true })).toBeNull();
    // One rejected pin says nothing about the daemon: keep what we knew.
    expect(daemonProblemAfter(null, { ok: false, error: "invalid" })).toBeNull();
    expect(daemonProblemAfter("no_token", { ok: false, error: "not_active" })).toBe("no_token");
  });
});

describe("messages", () => {
  it("show `commands` as code, and as plain text in a tooltip", () => {
    expect(plainText("Start den med `pek start`.")).toBe("Start den med pek start.");
    const parts = Rich({ text: "Start den med `pek start`." }) as unknown[];
    expect(parts).toHaveLength(3);
    expect(parts[0]).toBe("Start den med ");
    expect((parts[1] as { type: string; props: { children: string } }).type).toBe("code");
    expect((parts[1] as { props: { children: string } }).props.children).toBe("pek start");
  });
});
