// «Fang på alle sider» as the settings page shows it (#40). Background registers the listener only with the choice on
// and `<all_urls>` granted (the screenshot permission), so without screenshots it is off whatever is stored. The stored
// choice stays, and the listener comes back when screenshots are allowed again.

export type AllSitesState =
  /** Not read yet: the choice or the permission. */
  | "unknown"
  | "off"
  | "on"
  /** Chosen, but off: screenshots (`<all_urls>`) are not allowed. */
  | "needs-screenshots";

export function allSitesState(chosen: boolean | null, screenshots: boolean | null): AllSitesState {
  if (chosen === false) return "off";
  if (chosen === null || screenshots === null) return "unknown";
  return screenshots ? "on" : "needs-screenshots";
}
