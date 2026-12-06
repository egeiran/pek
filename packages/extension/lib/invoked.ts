// Motion (plan §7.11, #40): Chrome lets Pek record a tab (tabCapture) only after the user invoked Pek there, with the
// wake key or the toolbar icon (activeTab). That holds while the tab stays on the same origin (S10a), so background
// keeps the origin it was given for, per tab, and a page asks with its own address: another port is another origin.

export interface Invocation {
  origin: string;
  at: number;
}

/** "http://localhost:3000", or null for an address without an origin (about:blank, a data: URL). */
export function originOf(url: string): string | null {
  try {
    const origin = new URL(url).origin;
    return origin === "null" ? null : origin;
  } catch {
    return null;
  }
}

/** What background stores when the wake key or the icon is used in a tab. */
export function invocation(url: string, at = Date.now()): Invocation | null {
  const origin = originOf(url);
  return origin ? { origin, at } : null;
}

/** Whether a tab invoked as `stored` may record the page at `url`. */
export function invokedHere(stored: unknown, url: string): boolean {
  const origin = originOf(url);
  if (!origin || !stored || typeof stored !== "object") return false;
  return (stored as { origin?: unknown }).origin === origin;
}
