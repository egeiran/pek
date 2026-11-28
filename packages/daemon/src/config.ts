// Paths, port and token. Kept dependency-free: `pek hook` imports this on every prompt.
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const DEFAULT_PORT = 4747;
export const HOST = "127.0.0.1";

/** ~/.pek, overridable with PEK_HOME (tests use a temp dir). */
export function pekHome(): string {
  return process.env.PEK_HOME || join(homedir(), ".pek");
}

/** 4747, overridable with PEK_PORT. */
export function pekPort(): number {
  const raw = process.env.PEK_PORT;
  const port = raw ? Number(raw) : DEFAULT_PORT;
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : DEFAULT_PORT;
}

export function daemonUrl(port = pekPort()): string {
  return `http://${HOST}:${port}`;
}

export function tokenPath(home = pekHome()): string {
  return join(home, "token");
}

export function readToken(home = pekHome()): string | null {
  try {
    const token = readFileSync(tokenPath(home), "utf8").trim();
    return token || null;
  } catch {
    return null;
  }
}

/** Returns the token, creating ~/.pek/token (mode 600) on first use. */
export function ensureToken(home = pekHome()): string {
  const existing = readToken(home);
  if (existing) return existing;
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const token = randomBytes(24).toString("base64url");
  try {
    // "wx": never overwrite a token another process created in the meantime.
    writeFileSync(tokenPath(home), `${token}\n`, { flag: "wx", mode: 0o600 });
    return token;
  } catch (error) {
    const raced = readToken(home);
    if (raced) return raced;
    throw error;
  }
}
