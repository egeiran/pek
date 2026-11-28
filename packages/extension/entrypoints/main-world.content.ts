// MAIN world: answers the isolated content script's probe with the raw component entries.
// Protocol (S1): a CustomEvent on the element itself (shared DOM = element identity) and a
// window.postMessage back. The channel name avoids collisions; it is not a security boundary.
import { readChainEntries } from "@/lib/fiber";
import { DEV_MATCHES } from "@/lib/settings";
import { PROBE_EVENT, REPLY_FLAG } from "@/lib/probe-protocol";

export default defineContentScript({
  matches: DEV_MATCHES,
  world: "MAIN",
  runAt: "document_start",
  main() {
    const flag = "__pekMainWorldInstalled";
    const globals = window as unknown as Record<string, unknown>;
    if (globals[flag]) return; // injected again after an extension update
    globals[flag] = true;
    window.addEventListener(
      PROBE_EVENT,
      (event) => {
        const requestId = (event as CustomEvent<unknown>).detail;
        if (typeof requestId !== "string") return;
        const target = event.target instanceof Element ? event.target : null;
        let entries: ReturnType<typeof readChainEntries> = [];
        try {
          entries = readChainEntries(target);
        } catch {
          // never break the page
        }
        window.postMessage({ [REPLY_FLAG]: true, requestId, entries }, location.origin);
      },
      true,
    );
  },
});
