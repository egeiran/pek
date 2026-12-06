import type { DaemonContact, RequestMap, RequestType, Result } from "./messages";

const contactListeners = new Set<(contact: DaemonContact) => void>();

/**
 * How the daemon answered the last time background asked it (#40), told after every request: the rail, the boxes and
 * the library all show «ingen kontakt» from this, whatever call found out.
 */
export function onDaemonContact(listener: (contact: DaemonContact) => void): () => void {
  contactListeners.add(listener);
  return () => contactListeners.delete(listener);
}

/** Typed request to the background script. Never throws. */
export async function send<K extends RequestType>(type: K, payload: RequestMap[K]["request"]): Promise<Result<RequestMap[K]["response"]>> {
  try {
    const response = (await browser.runtime.sendMessage({ type, ...payload })) as Result<RequestMap[K]["response"]> | undefined;
    if (response?.daemon !== undefined) for (const listener of contactListeners) listener(response.daemon);
    return response ?? { ok: false, error: "unknown", message: "no response from background" };
  } catch (error) {
    // "Extension context invalidated" after an update: this script is orphaned.
    return { ok: false, error: "unknown", message: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Runs `work` with Pek hidden (for a screenshot of the page as you see it) and always shows Pek again, also when
 * describing the page throws: before, an exception there left the overlay hidden until a reload (plan §12). A throw
 * becomes an «unknown» error, so the draft shows it instead of saving forever.
 */
export async function whileHidden<T>(hide: (hidden: boolean) => void, work: () => Promise<Result<T>>): Promise<Result<T>> {
  hide(true);
  try {
    return await work();
  } catch (error) {
    return { ok: false, error: "unknown", message: error instanceof Error ? error.message : String(error) };
  } finally {
    hide(false);
  }
}
