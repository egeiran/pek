import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { markLine } from "../src/marks.js";
import { VERSION } from "../src/version.js";

// `pnpm test` builds first, so this is the cli.js that `pek` runs.
const BUILT = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const run = (...args: string[]) => spawnSync(process.execPath, [BUILT, ...args], { encoding: "utf8", env: { PATH: process.env.PATH ?? "" } });

describe("pek (the command)", () => {
  it("has one real version, the same in the daemon and the extension", () => {
    const extension = JSON.parse(readFileSync(new URL("../../extension/package.json", import.meta.url), "utf8")) as { version: string };
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(VERSION).not.toBe("0.0.0");
    expect(extension.version).toBe(VERSION);
  });

  it("prints its version with --version, -v and version", () => {
    for (const flag of ["--version", "-v", "version"]) {
      const result = run(flag);
      expect(result.status).toBe(0);
      expect(result.stdout).toBe(`pek ${VERSION}\n`);
    }
  });

  it("says which command it does not know, on stderr, with exit 1", () => {
    const result = run("strat");
    expect(result.status).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toMatch(/^Ukjent kommando: strat\n\npek – /);
  });

  it("shows the usage for help and for no command, with exit 0", () => {
    for (const args of [[], ["help"], ["--help"], ["-h"]]) {
      const result = run(...args);
      expect(result.status).toBe(0);
      expect(result.stdout).toContain("pek --version");
    }
  });
});

describe("report marks", () => {
  it("are one set for install and doctor, details indented under the line", () => {
    expect(markLine("ok", "MCP: registrert")).toBe("✓ MCP: registrert");
    expect(markLine("change", "Hook: legges til")).toBe("→ Hook: legges til");
    expect(markLine("warn", "Skills: utdatert", ["a", "b"])).toBe("! Skills: utdatert\n    a\n    b");
    expect(markLine("fail", "Token: mangler")).toBe("✗ Token: mangler");
    expect(markLine("info", "Pins: 2")).toBe("• Pins: 2");
  });
});
