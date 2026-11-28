// The third review's cases (test/fixtures/review5, copied from the reviewer's scripts). The
// invariant: whatever Pek writes, every string, template and name in the file stays exactly the
// same — only the text between the tags of a plain element may change. (Most cases write nothing.)
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { TextEdits } from "../src/text-edit.js";
import { loadParser, parseFile, walk } from "../src/text-source.js";
import { cleanupAll, tempRepo } from "./helpers.js";
// @ts-expect-error -- plain .mjs fixtures without types
import { cases } from "./fixtures/review5/collect.mjs";

afterEach(cleanupAll);

// @ts-expect-error -- plain .mjs fixtures without types
await import("./fixtures/review5/c1-cases.mjs");
// @ts-expect-error -- plain .mjs fixtures without types
await import("./fixtures/review5/c2-controls.mjs");
// @ts-expect-error -- plain .mjs fixtures without types
await import("./fixtures/review5/c3-more.mjs");

interface Case {
  name: string;
  files: Record<string, string>;
  req: { oldText: string; newText: string; componentChain?: string[] };
}

/** Every string literal, template part and identifier in the repo's files, in order (other files: whole content). */
async function codeFingerprint(repo: string, files: string[]): Promise<string[]> {
  const parser = await loadParser();
  const out: string[] = [];
  for (const file of files) {
    const source = readFileSync(join(repo, file), "utf8");
    if (!/\.(tsx?|jsx?|mjs)$/.test(file)) {
      out.push(`${file}:${source}`);
      continue;
    }
    const parsed = parseFile(parser, file, source);
    if (!parsed) throw new Error(`${file} does not parse`);
    walk(parsed.program, (node) => {
      if (node.type === "StringLiteral") out.push(`S:${String(node.value)}`);
      else if (node.type === "TemplateElement") out.push(`T:${(node.value as { raw: string }).raw}`);
      else if (node.type === "Identifier" || node.type === "JSXIdentifier") out.push(`I:${String(node.name)}`);
    });
  }
  return out;
}

describe("third review: only text between the tags of a plain element can change", () => {
  it("collected every case", () => {
    expect((cases as Case[]).length).toBeGreaterThanOrEqual(30);
  });

  for (const c of cases as Case[]) {
    it(c.name, async () => {
      const repo = tempRepo();
      for (const [file, content] of Object.entries(c.files)) {
        mkdirSync(dirname(join(repo, file)), { recursive: true });
        writeFileSync(join(repo, file), content);
      }
      execFileSync("git", ["-C", repo, "add", "-A"]);
      const files = Object.keys(c.files);
      const before = await codeFingerprint(repo, files);
      const result = await new TextEdits().apply({ repo, scope: repo, componentChain: [], ...c.req });
      expect(await codeFingerprint(repo, files), JSON.stringify(result)).toEqual(before);
      if (result.status !== "applied") expect(execFileSync("git", ["-C", repo, "diff"], { encoding: "utf8" })).toBe("");
    });
  }
});
