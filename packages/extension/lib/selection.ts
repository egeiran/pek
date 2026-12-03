// Picking several at once (#31): pins in the list on the rail, cards in the library. Pure, so it is unit-tested.

/** One more, or one less. */
export function toggle(selected: readonly string[], id: string): string[] {
  return selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
}

/**
 * ⇧-click: everything from the one clicked last (`anchor`) to this one, in the order shown, gets the state this one
 * gets (picked, or unpicked if it was picked), as in a mail list. Without an anchor that is still shown, just this one.
 */
export function span(order: readonly string[], selected: readonly string[], anchor: string | null, id: string): string[] {
  const from = anchor === null ? -1 : order.indexOf(anchor);
  const to = order.indexOf(id);
  if (from < 0 || to < 0) return toggle(selected, id);
  const range = order.slice(Math.min(from, to), Math.max(from, to) + 1);
  if (selected.includes(id)) return selected.filter((x) => !range.includes(x));
  return [...selected, ...range.filter((x) => !selected.includes(x))];
}

/** «Velg alle»: all of these, or none of them when they all are picked already. */
export function toggleAll(selected: readonly string[], ids: readonly string[]): string[] {
  if (ids.length > 0 && ids.every((id) => selected.includes(id))) return selected.filter((id) => !ids.includes(id));
  return [...selected, ...ids.filter((id) => !selected.includes(id))];
}

/** How many of `ids` are picked, for a «velg alle» box: all, some (mixed) or none. */
export function coverage(selected: readonly string[], ids: readonly string[]): "all" | "some" | "none" {
  const picked = ids.filter((id) => selected.includes(id)).length;
  return picked === 0 ? "none" : picked === ids.length ? "all" : "some";
}

/** Only what is shown: a pick the user can no longer see (another filter, a search) is never acted on. */
export function shownOnly(selected: readonly string[], shown: readonly string[]): string[] {
  return selected.filter((id) => shown.includes(id));
}
