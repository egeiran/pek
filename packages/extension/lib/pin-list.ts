// The pin list on the rail (plan §7.8, #30): every pin in the repo, this page first, then the others by page.
// Pure, so it is unit-tested; the overlay renders it.
import type { Pin } from "@pek/shared";
import { ACTIVE_STATUSES } from "./status";

export type PinFilter = "active" | "waiting" | "fixed";

export const FILTER_LABEL: Record<PinFilter, string> = { active: "Aktive", waiting: "Venter på deg", fixed: "Fikset" };

export function matches(pin: Pick<Pin, "status">, filter: PinFilter): boolean {
  if (filter === "waiting") return pin.status === "needs_input";
  if (filter === "fixed") return pin.status === "fixed";
  return ACTIVE_STATUSES.includes(pin.status);
}

/** «Fjernet» at the bottom of the pin list (#40, board 3 B): removed or turned down this long ago at most. */
export const REMOVED_DAYS = 14;

/** What «Fjern» or the agent took away the last REMOVED_DAYS days (by when it last changed), newest first. */
export function removedPins(pins: readonly Pin[], now = Date.now()): Pin[] {
  const since = now - REMOVED_DAYS * 24 * 60 * 60 * 1000;
  return pins
    .filter((pin) => (pin.status === "wontfix" || pin.status === "verified") && Date.parse(pin.updatedAt) >= since)
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}

/** Who took it away, and the agent's note: «Avvist av agenten: «…»», «Fjernet av deg», «Fjernet av deg etter at den var fikset». */
export function removedLine(pin: Pick<Pin, "status" | "statusBy" | "statusNote">): string {
  const note = pin.statusNote?.trim();
  if (pin.statusBy === "agent") {
    const what = pin.status === "wontfix" ? "Avvist av agenten" : "Fikset og sjekket av agenten";
    return note ? `${what}: «${note}»` : what;
  }
  return pin.status === "verified" ? "Fjernet av deg etter at den var fikset" : "Fjernet av deg";
}

/**
 * «Hent tilbake»: a pin removed after it was fixed is fixed again (nothing to do for an agent); anything else is open
 * again, for the session it was sent to if that still runs, else the queue (#40, `reopen`).
 */
export function restoreOf(pin: Pick<Pin, "status">): { status: "fixed" } | { reopen: "session" } {
  return pin.status === "verified" ? { status: "fixed" } : { reopen: "session" };
}

export function pathOf(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return "";
  }
}

export interface PinGroups {
  here: Pin[];
  elsewhere: { route: string; pins: Pin[] }[];
}

/** This page's pins first, then each other page's, newest first within a page; pages in the order of their newest pin. */
export function groupPins(pins: readonly Pin[], path: string, filter: PinFilter): PinGroups {
  const shown = pins.filter((pin) => matches(pin, filter)).sort((a, b) => b.number - a.number);
  const here = shown.filter((pin) => pathOf(pin.page.url) === path);
  const byRoute = new Map<string, Pin[]>();
  for (const pin of shown) {
    const route = pathOf(pin.page.url);
    if (route === path) continue;
    byRoute.set(route, [...(byRoute.get(route) ?? []), pin]);
  }
  return { here, elsewhere: [...byRoute].map(([route, list]) => ({ route, pins: list })) };
}

export function counts(pins: readonly Pin[]): Record<PinFilter, number> {
  return {
    active: pins.filter((pin) => matches(pin, "active")).length,
    waiting: pins.filter((pin) => matches(pin, "waiting")).length,
    fixed: pins.filter((pin) => matches(pin, "fixed")).length,
  };
}

const short = (value: string, max: number) => (value.length > max ? `${value.slice(0, max - 1)}…` : value);

/** What the pin points at, in a few words: «NavButton», ««Vi brenner» i Hero», «område i ProductList», «hele siden». */
export function whereLabel(target: Pin["target"]): string {
  if (target.kind === "text") {
    const component = target.componentChain.at(-1);
    return `«${short(target.exact, 28)}»${component ? ` i ${component}` : ""}`;
  }
  if (target.kind === "area") {
    if (target.wholePage) return "hele siden";
    const component = target.container?.componentChain.at(-1);
    return component ? `område i ${component}` : "område";
  }
  return target.componentChain.at(-1) ?? target.tagName;
}

/** «3 elementer · ProductCard, NavButton»: what several elements in one pin are, the same name once (#35). */
export function elementsLabel(elements: readonly { componentChain: readonly string[]; tagName: string }[]): string {
  const names = [...new Set(elements.map((element) => element.componentChain.at(-1) ?? element.tagName))];
  const shown = names.slice(0, 2).map((name) => short(name, 24)).join(", ");
  return `${elements.length} elementer · ${shown}${names.length > 2 ? ", …" : ""}`;
}

/** What a pin points at, in a few words: as `whereLabel`, or «3 elementer · …». */
export function pinWhere(pin: Pick<Pin, "target" | "moreElements">): string {
  const more = pin.moreElements ?? []; // a daemon from before protocol 9 does not send it
  return pin.target.kind === "element" && more.length > 0 ? elementsLabel([pin.target, ...more]) : whereLabel(pin.target);
}

/**
 * Where to go for a pin on another page: the same origin as this page, at the path of the pin's address, the one
 * the list shows it under (not `page.route`, which a pin file could set to something else). No query or fragment,
 * and never a path that starts with `//`: a dev server could take that as an address on another host. A pin file
 * is data (it can be committed or edited), and `javascript:` is a valid URL (review 1.12).
 */
export function routeUrl(pin: Pick<Pin, "page">, origin: string): string | null {
  const path = pathOf(pin.page.url);
  if (!path.startsWith("/") || path.startsWith("//")) return null;
  try {
    const url = new URL(path, origin);
    // `//`, also written `%2F%2F`: a dev server that decodes the path before it redirects could leave this origin.
    const decoded = (() => {
      try {
        return decodeURIComponent(url.pathname);
      } catch {
        return "//";
      }
    })();
    return url.origin === origin && !decoded.startsWith("//") && !decoded.startsWith("/\\") ? `${url.origin}${url.pathname}` : null;
  } catch {
    return null;
  }
}
