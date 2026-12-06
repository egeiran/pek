// «Lagt ved» only for what was (#40): a reference saved elsewhere goes on the newest draft, unless it is there already
// or the draft has all it can take.

/** What putting reference `id` on a draft with `attached` does. */
export function attachAnswer(attached: readonly { id: string }[], id: string, limit: number): "added" | "already" | "full" {
  if (attached.some((ref) => ref.id === id)) return "already";
  return attached.length >= limit ? "full" : "added";
}
