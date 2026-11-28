// Isolated world. ⌥+click → ask the MAIN world for the chain → forward to background.
(() => {
  const PROBE_EVENT = "__pek_s1_probe";
  const MAX_CHAIN = 6;
  const pending = new Map();

  // Next.js App Router internals seen in Next 15.5 dev (see s1-run.log). Exact-name blocklist:
  // fragile across Next versions, but a user component called e.g. "ErrorBoundary" is also
  // filtered, which is acceptable for MVP.
  const NEXT_INTERNALS = new Set([
    "Root", "ServerRoot", "AppRouter", "Router", "HotReload", "RootErrorBoundary",
    "ErrorBoundary", "ErrorBoundaryHandler", "AppDevOverlayErrorBoundary",
    "DevRootHTTPAccessFallbackBoundary", "HTTPAccessFallbackBoundary",
    "HTTPAccessFallbackErrorBoundary", "RedirectBoundary", "RedirectErrorBoundary",
    "LoadingBoundary", "SegmentViewNode", "OuterLayoutRouter", "InnerLayoutRouter",
    "SegmentStateProvider", "RenderFromTemplateContext", "ScrollAndFocusHandler",
    "InnerScrollAndFocusHandler", "MetadataBoundary", "ViewportBoundary", "OutletBoundary",
    // Next 16 (seen on 16.4.6 in a real project): scroll handler renamed; next/link's component.
    "ScrollHandler", "InnerScrollHandler", "LinkComponent",
  ]);

  // entries: innermost → outermost. Returns outer → inner, user components only, max 6 nearest.
  function toComponentChain(entries) {
    const chain = [];
    for (const { name } of [...entries].reverse()) {
      if (NEXT_INTERNALS.has(name) || name.startsWith("__")) continue;
      if (chain.at(-1) !== name) chain.push(name); // memo(forwardRef(X)) yields X twice
    }
    return chain.slice(-MAX_CHAIN);
  }

  function describe(el) {
    const testid = el.getAttribute("data-testid");
    return {
      tag: el.tagName.toLowerCase(),
      testid,
      classes: [...el.classList],
      text: (el.innerText || "").trim().slice(0, 60),
    };
  }

  window.addEventListener(
    "click",
    (event) => {
      if (!event.altKey) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const el = event.target instanceof Element ? event.target : null;
      if (!el) return;
      const requestId = crypto.randomUUID();
      pending.set(requestId, describe(el));
      // Shared DOM: the MAIN-world listener sees the same element as event.target.
      el.dispatchEvent(new CustomEvent(PROBE_EVENT, { detail: requestId, bubbles: true, composed: true }));
    },
    true,
  );

  window.addEventListener("message", (event) => {
    if (event.source !== window || !event.data || event.data.__pekS1Reply !== true) return;
    const target = pending.get(event.data.requestId);
    if (!target) return;
    pending.delete(event.data.requestId);
    const result = event.data.result;
    const componentChain = toComponentChain(result.entries);
    const record = { url: location.href, target, componentChain, result };
    console.log("[pek-s1]", JSON.stringify(record));
    chrome.runtime.sendMessage({ type: "s1-chain", record });
  });
})();
