import type { RequestMap, RequestType, Result } from "./messages";

/** Typed request to the background script. Never throws. */
export async function send<K extends RequestType>(type: K, payload: RequestMap[K]["request"]): Promise<Result<RequestMap[K]["response"]>> {
  try {
    const response = (await browser.runtime.sendMessage({ type, ...payload })) as Result<RequestMap[K]["response"]> | undefined;
    return response ?? { ok: false, error: "unknown", message: "no response from background" };
  } catch (error) {
    // "Extension context invalidated" after an update: this script is orphaned.
    return { ok: false, error: "unknown", message: error instanceof Error ? error.message : String(error) };
  }
}
