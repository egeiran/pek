import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ensureToken, readToken, tokenPath } from "../src/config.js";
import { isValidPinId, newPinId } from "../src/ids.js";
import { findRepoRoot } from "../src/repo-root.js";
import { cleanupAll, tempDir, tempRepo } from "./helpers.js";

afterEach(cleanupAll);

describe("ids", () => {
  it("generates 10-char alphanumeric ids that pass validation", () => {
    const ids = new Set(Array.from({ length: 500 }, () => newPinId()));
    expect(ids.size).toBe(500);
    for (const id of ids) {
      expect(id).toMatch(/^[0-9a-zA-Z]{10}$/);
      expect(isValidPinId(id)).toBe(true);
    }
    expect(isValidPinId("../x")).toBe(false);
    expect(isValidPinId("")).toBe(false);
  });
});

describe("token", () => {
  it("is created once with mode 600 and then reused", () => {
    const home = join(tempDir(), "nested", ".pek");
    expect(readToken(home)).toBeNull();
    const token = ensureToken(home);
    expect(token.length).toBeGreaterThanOrEqual(32);
    expect(statSync(tokenPath(home)).mode & 0o777).toBe(0o600);
    expect(ensureToken(home)).toBe(token);
  });
});

describe("findRepoRoot", () => {
  it("finds the root from a subfolder, follows symlinks and handles worktree-style .git files", () => {
    const repo = tempRepo();
    mkdirSync(join(repo, "a", "b"), { recursive: true });
    expect(findRepoRoot(join(repo, "a", "b"))).toBe(repo);
    expect(findRepoRoot(repo)).toBe(repo);
    const worktree = tempDir();
    writeFileSync(join(worktree, ".git"), "gitdir: /elsewhere\n");
    expect(findRepoRoot(worktree)).toBe(worktree);
    expect(findRepoRoot(tempDir())).toBeNull();
    expect(findRepoRoot("/definitely/not/here")).toBeNull();
  });
});

describe("pek setup", () => {
  it("prints absolute paths and quotes the ones with spaces", async () => {
    const { setupCommands } = await import("../src/setup.js");
    const plain = setupCommands("/usr/bin/node", "/opt/pek/cli.js");
    expect(plain.mcpAdd).toBe("claude mcp add --scope user pek -- /usr/bin/node /opt/pek/cli.js mcp");
    const spaced = setupCommands("/Applications/My Node/node", "/Users/me/it's here/cli.js");
    expect(spaced.hookSettings.hooks.UserPromptSubmit[0]?.hooks[0]?.command).toBe(
      "'/Applications/My Node/node' '/Users/me/it'\\''s here/cli.js' hook",
    );
  });
});
