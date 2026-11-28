import { readFileSync, statSync } from "node:fs";

/** Version from package.json (dist/version.js → ../package.json). */
export const VERSION: string = (() => {
  try {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version?: unknown };
    return typeof pkg.version === "string" ? pkg.version : "0.0.0";
  } catch {
    return "0.0.0";
  }
})();

/**
 * When this build was made (mtime of the built server, in ms). The daemon reports the value it
 * started with; `pek doctor` compares it with the current build, so a daemon still running an older
 * build after `pnpm -r build` is noticed even when the API (protocol) did not change.
 */
export function currentBuild(): number {
  try {
    return Math.round(statSync(new URL("./server.js", import.meta.url)).mtimeMs);
  } catch {
    return 0;
  }
}
