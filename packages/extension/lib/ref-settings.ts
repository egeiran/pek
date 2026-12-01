// «Gjør som dette» (plan §7.11): where Pek may capture. Off by default: the wake key (⌥⇧P) is the
// main way, and Pek runs on a page only after you press it. «Fang på alle sider» adds an idle
// listener everywhere except the dev pages (the overlay is there) and the sites in «aldri her».
import { DEV_MATCHES } from "./settings";

export const REF_SETTINGS_KEY = "pek:refs";

export interface RefSettings {
  allSites: boolean;
  /** Origins where the listener never runs, e.g. "https://mail.example.com". */
  neverHere: string[];
}

export const DEFAULT_REF_SETTINGS: RefSettings = { allSites: false, neverHere: [] };

/** "https://mail.example.com" from anything with a web origin; null otherwise. */
export function originOf(value: string): string | null {
  try {
    const url = new URL(value.includes("://") ? value : `https://${value}`);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname || url.hostname.includes("*")) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function normalizeRefSettings(raw: unknown): RefSettings {
  const value = (raw ?? {}) as { allSites?: unknown; neverHere?: unknown };
  const list = Array.isArray(value.neverHere) ? value.neverHere : [];
  const neverHere = [...new Set(list.map((item) => (typeof item === "string" ? originOf(item) : null)).filter((o): o is string => o !== null))].slice(0, 200);
  return { allSites: value.allSites === true, neverHere };
}

/**
 * Match patterns ignore the port, so «aldri her» for https://mail.example.com:8443 is the whole host
 * on that scheme. Chrome rejects a pattern with a port, hence host only.
 */
export function listenerExcludes(settings: RefSettings): string[] {
  const own = settings.neverHere.map((origin) => {
    const url = new URL(origin);
    return `${url.protocol}//${url.hostname}/*`;
  });
  return [...DEV_MATCHES, ...new Set(own)];
}

/** A page the overlay runs on (DEV_MATCHES), from its URL. */
export function isDevUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  const host = url.hostname;
  if (url.protocol === "https:") return host === "localhost";
  if (url.protocol !== "http:") return false;
  return host === "localhost" || host === "127.0.0.1" || host.endsWith(".localhost");
}

/** Whether `url` is in «aldri her»: same scheme and host (match patterns ignore the port, so does this). */
export function isNeverHere(settings: RefSettings, value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return settings.neverHere.some((origin) => {
    const never = new URL(origin);
    return never.protocol === url.protocol && never.hostname === url.hostname;
  });
}
