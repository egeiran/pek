// Runs in the page's MAIN world. Reads the React fiber tree on demand (never at load:
// before hydration there is no __reactFiber$ key on the DOM nodes).
(() => {
  const PROBE_EVENT = "__pek_s1_probe";
  // Fiber tags (stable React 16–19): Function, Class, ForwardRef, Memo, SimpleMemo.
  const COMPONENT_TAGS = new Set([0, 1, 11, 14, 15]);

  function nameOf(type) {
    if (!type) return null;
    if (typeof type === "function") return type.displayName || type.name || null;
    if (typeof type === "object") {
      // memo → type.type, forwardRef → type.render
      return type.displayName || nameOf(type.type) || nameOf(type.render) || null;
    }
    return null;
  }

  function findFiber(el) {
    for (let node = el; node; node = node.parentElement) {
      const key = Object.keys(node).find((k) => k.startsWith("__reactFiber$"));
      if (key) return node[key];
    }
    return null;
  }

  // Returns entries innermost → outermost, raw (no filtering), so the spike can see everything.
  function readChain(el) {
    const fiber = findFiber(el);
    if (!fiber) return { react: false, entries: [] };
    const entries = [];
    for (let f = fiber; f; f = f.return) {
      if (COMPONENT_TAGS.has(f.tag)) {
        const name = nameOf(f.type);
        if (name) entries.push({ name, env: "client", tag: f.tag });
      }
      // React 19 dev: Server Components that produced this fiber are listed in _debugInfo.
      if (Array.isArray(f._debugInfo)) {
        for (let i = f._debugInfo.length - 1; i >= 0; i--) {
          const info = f._debugInfo[i];
          if (info && typeof info.name === "string") {
            entries.push({ name: info.name, env: info.env || "server" });
          }
        }
      }
    }
    return { react: true, entries };
  }

  window.addEventListener(
    PROBE_EVENT,
    (event) => {
      const requestId = event.detail; // string, set by the isolated world
      const result = readChain(event.target);
      window.postMessage({ __pekS1Reply: true, requestId, result }, location.origin);
    },
    true,
  );
})();
