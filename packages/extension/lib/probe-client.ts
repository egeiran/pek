// Isolated world side of the probe: ask the MAIN world for an element's component entries.
import type { ChainEntry } from "./component-chain";
import { PROBE_EVENT, REPLY_FLAG } from "./probe-protocol";

const pending = new Map<string, (entries: ChainEntry[]) => void>();
let listening = false;

function listen(): void {
  if (listening) return;
  listening = true;
  window.addEventListener("message", (event: MessageEvent<unknown>) => {
    if (event.source !== window) return;
    const data = event.data as { [REPLY_FLAG]?: unknown; requestId?: unknown; entries?: unknown } | null;
    if (!data || data[REPLY_FLAG] !== true || typeof data.requestId !== "string") return;
    const done = pending.get(data.requestId);
    if (!done) return;
    pending.delete(data.requestId);
    done(Array.isArray(data.entries) ? (data.entries as ChainEntry[]) : []);
  });
}

/** Resolves with [] after `timeoutMs` (no React, or the MAIN world script is missing). */
export function requestChainEntries(el: Element, timeoutMs = 150): Promise<ChainEntry[]> {
  listen();
  const requestId = crypto.randomUUID();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(requestId);
      resolve([]);
    }, timeoutMs);
    pending.set(requestId, (entries) => {
      clearTimeout(timer);
      resolve(entries);
    });
    el.dispatchEvent(new CustomEvent(PROBE_EVENT, { detail: requestId, bubbles: true, composed: true }));
  });
}
