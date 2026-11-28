// Runs in the page's MAIN world: reads the React fiber tree behind a DOM node, on demand
// (never at load: before hydration there is no __reactFiber$ key).

/** The few fiber fields we read. React's internals are untyped, so this is all optional. */
interface FiberLike {
  tag?: number;
  type?: unknown;
  return?: FiberLike | null;
  _debugInfo?: unknown;
}

import type { ChainEntry } from "./component-chain";

// Stable since React 16: FunctionComponent, ClassComponent, ForwardRef, MemoComponent, SimpleMemoComponent.
const COMPONENT_TAGS = new Set([0, 1, 11, 14, 15]);

export function componentName(type: unknown, depth = 0): string | null {
  if (!type || depth > 3) return null;
  if (typeof type === "function") {
    const fn = type as { displayName?: unknown; name?: unknown };
    if (typeof fn.displayName === "string" && fn.displayName) return fn.displayName;
    return typeof fn.name === "string" && fn.name ? fn.name : null;
  }
  if (typeof type === "object") {
    const obj = type as { displayName?: unknown; type?: unknown; render?: unknown };
    if (typeof obj.displayName === "string" && obj.displayName) return obj.displayName;
    return componentName(obj.type, depth + 1) ?? componentName(obj.render, depth + 1); // memo → type, forwardRef → render
  }
  return null;
}

export function findFiber(el: Element | null): FiberLike | null {
  for (let node: Element | null = el; node; node = node.parentElement) {
    const key = Object.keys(node).find((k) => k.startsWith("__reactFiber$"));
    if (key) return (node as unknown as Record<string, FiberLike>)[key] ?? null;
  }
  return null;
}

/** Entries innermost → outermost: client components from fiber.return, Server Components from _debugInfo. */
export function readChainEntries(el: Element | null, maxFibers = 500): ChainEntry[] {
  const entries: ChainEntry[] = [];
  let steps = 0;
  for (let fiber = findFiber(el); fiber && steps < maxFibers; fiber = fiber.return ?? null, steps++) {
    if (fiber.tag !== undefined && COMPONENT_TAGS.has(fiber.tag)) {
      const name = componentName(fiber.type);
      if (name) entries.push({ name, env: "client" });
    }
    // React 19 dev: the Server Components that produced this fiber (App Router).
    if (Array.isArray(fiber._debugInfo)) {
      for (let i = fiber._debugInfo.length - 1; i >= 0; i--) {
        const info = fiber._debugInfo[i] as { name?: unknown; env?: unknown } | null;
        if (info && typeof info.name === "string") {
          entries.push({ name: info.name, env: typeof info.env === "string" ? info.env : "server" });
        }
      }
    }
  }
  return entries;
}
