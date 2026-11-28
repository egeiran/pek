// Raw fiber entries → the chain the agent sees (plan §7.3). Pure, so it is unit-tested.
import { LIMITS } from "@pek/shared/limits";

/** One component found while walking up from the clicked element. */
export interface ChainEntry {
  name: string;
  /** "client" for fibers, the RSC env (e.g. "Server") for entries from _debugInfo. */
  env: string;
}

export const MAX_CHAIN = 6;

/**
 * The page controls these names (displayName, or a forged probe reply): drop anything that is
 * not a plausible component name instead of sending it on to the agent.
 */
function usableName(name: unknown): name is string {
  return typeof name === "string" && name.length > 0 && name.length <= LIMITS.componentName && !/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(name);
}

/**
 * Next.js App Router internals, seen in Next 15.5 and 16.4 dev builds (spikes/s1-component-chain).
 * Exact names: a user component that happens to be called e.g. "ErrorBoundary" is filtered too,
 * which is acceptable for the MVP.
 */
export const NEXT_INTERNALS: ReadonlySet<string> = new Set([
  "Root", "ServerRoot", "AppRouter", "Router", "HotReload", "RootErrorBoundary",
  "ErrorBoundary", "ErrorBoundaryHandler", "AppDevOverlayErrorBoundary",
  "DevRootHTTPAccessFallbackBoundary", "HTTPAccessFallbackBoundary",
  "HTTPAccessFallbackErrorBoundary", "RedirectBoundary", "RedirectErrorBoundary",
  "LoadingBoundary", "SegmentViewNode", "OuterLayoutRouter", "InnerLayoutRouter",
  "SegmentStateProvider", "RenderFromTemplateContext", "ScrollAndFocusHandler",
  "InnerScrollAndFocusHandler", "MetadataBoundary", "ViewportBoundary", "OutletBoundary",
  // Next 16
  "ScrollHandler", "InnerScrollHandler", "LinkComponent",
]);

/**
 * @param entries innermost → outermost, as read from the fiber tree.
 * @returns outermost → innermost, user components only, the MAX_CHAIN nearest ones.
 *   Empty when every name looks minified (production build): noise is worse than nothing.
 */
export function toComponentChain(entries: readonly ChainEntry[], max = MAX_CHAIN): string[] {
  const chain: string[] = [];
  for (let i = entries.length - 1; i >= 0; i--) {
    const name = entries[i]?.name;
    if (!usableName(name) || NEXT_INTERNALS.has(name) || name.startsWith("__")) continue;
    if (chain.at(-1) !== name) chain.push(name); // memo(forwardRef(X)) and RSC + client give X twice
  }
  const nearest = chain.slice(-max);
  if (nearest.length > 0 && nearest.every((name) => name.length <= 2)) return [];
  return nearest;
}

/** "NavButton · button.px-4" for the hover label. */
export function hoverLabel(chain: readonly string[], selector: string): string {
  const name = chain.at(-1);
  return name ? `${name} · ${selector}` : selector;
}
