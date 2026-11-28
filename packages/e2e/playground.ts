import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * URL of a `next dev` already running from the playground folder, or null.
 * Next 16 refuses a second dev server in the same folder ("Another next dev server is already
 * running"), so the tests must reuse the user's one. Next records it in .next/dev/lock.
 */
export function runningPlayground(dir: string): string | null {
  try {
    const lock = JSON.parse(readFileSync(join(dir, ".next", "dev", "lock"), "utf8")) as { pid?: unknown; appUrl?: unknown };
    if (typeof lock.pid !== "number" || typeof lock.appUrl !== "string") return null;
    process.kill(lock.pid, 0); // throws if the process is gone (stale lock)
    return new URL(lock.appUrl).origin;
  } catch {
    return null;
  }
}
