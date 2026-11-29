// «Velg referanser» (plan §7.11): the agent shows the user a few references from the bank, in the
// browser, and waits for the pick. Kept in memory like text-edit undo: a pick is a short exchange,
// and what the user picked or passed over is written to the references themselves (pickedCount,
// passedCount), which is what lasts. A pick tied to a pin attaches the picked ones to it.
import { Pick, type PickCreate } from "@pek/shared";
import { newPinId } from "./ids.js";
import type { RefStore } from "./refs.js";
import { repoFamily } from "./repo-root.js";
import type { PinStore } from "./store.js";

/** What attaching the picked references to the pin gave: those on it, and why the rest are not. */
export interface AttachResult {
  attached: string[];
  error?: string;
}

/** An unanswered pick is dropped after this long (the agent has long since moved on). */
const OPEN_FOR_MS = 60 * 60 * 1000;
/** And an answered one is kept a little, so a slow poll still gets the answer. */
const ANSWERED_FOR_MS = 10 * 60 * 1000;

export class PickError extends Error {
  constructor(
    readonly code: "not_found" | "no_candidates" | "answered" | "not_a_candidate",
    message: string,
  ) {
    super(message);
  }
}

export class Picks {
  private picks = new Map<string, Pick>();
  /** Per pick: its repo and that repo's worktree family, so a dev page on the main checkout sees a worktree session's pick. */
  private families = new Map<string, string[]>();

  constructor(
    private readonly refs: RefStore,
    /** Attaches the picked references to the pick's pin (the server wires this to the pin store). */
    private readonly attach: (pinId: string, bankIds: readonly string[]) => Promise<AttachResult> = async (_pin, ids) => ({ attached: [...ids] }),
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** Only candidates that are in the bank (saved, not expired) are shown; none left is an error. */
  async create(input: PickCreate): Promise<Pick> {
    this.prune();
    const candidates: string[] = [];
    for (const id of new Set(input.candidates)) {
      const ref = await this.refs.get(id);
      if (ref?.state === "saved") candidates.push(id);
    }
    if (candidates.length === 0) throw new PickError("no_candidates", "ingen av kandidatene finnes i banken");
    let id = `p_${newPinId(10)}`;
    while (this.picks.has(id)) id = `p_${newPinId(10)}`;
    const pick = Pick.parse({ ...input, candidates, id, status: "open", picked: [], passed: [], createdAt: new Date(this.now()).toISOString() });
    this.picks.set(id, pick);
    this.families.set(id, familyOf(input.repo));
    return pick;
  }

  get(id: string): Pick | null {
    this.prune();
    return this.picks.get(id) ?? null;
  }

  /** Open picks, newest first; only those for `repo` (or its worktree family) when given. */
  open(repo?: string): Pick[] {
    this.prune();
    const asking = repo ? familyOf(repo) : null;
    return [...this.picks.values()]
      .filter((pick) => pick.status === "open" && (!asking || (this.families.get(pick.id) ?? [pick.repo]).some((member) => asking.includes(member))))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }

  /** The user's choice. What was shown but not picked counts as «not this». Once only. */
  async answer(id: string, picked: readonly string[]): Promise<Pick> {
    const pick = this.get(id);
    if (!pick) throw new PickError("not_found", `pick ${id} not found`);
    if (pick.status !== "open") throw new PickError("answered", "valget er allerede sendt");
    const chosen = [...new Set(picked)];
    const stray = chosen.find((ref) => !pick.candidates.includes(ref));
    if (stray) throw new PickError("not_a_candidate", `${stray} var ikke blant kandidatene`);
    const passed = pick.candidates.filter((ref) => !chosen.includes(ref));
    // Answered before anything is awaited: a second answer (a double click) gets 409, not a second attach.
    const at = new Date(this.now()).toISOString();
    this.picks.set(id, Pick.parse({ ...pick, status: "answered", picked: chosen, passed, answeredAt: at }));
    await this.refs.recordPick(chosen, passed);
    // Attach first, so the answer says what really went on the pin (a full pin, a pin that is gone).
    let result: AttachResult = { attached: [] };
    if (pick.pinId && chosen.length > 0) {
      result = await this.attach(pick.pinId, chosen).catch((error: unknown) => ({ attached: [], error: error instanceof Error ? error.message : String(error) }));
    }
    const answered = Pick.parse({
      ...pick,
      status: "answered",
      picked: chosen,
      passed,
      attached: result.attached,
      ...(result.error ? { attachError: result.error.slice(0, 500) } : {}),
      answeredAt: at,
    });
    this.picks.set(id, answered);
    return answered;
  }

  private prune(): void {
    const now = this.now();
    for (const [id, pick] of this.picks) {
      const age = now - Date.parse(pick.answeredAt ?? pick.createdAt);
      if (age > (pick.status === "open" ? OPEN_FOR_MS : ANSWERED_FOR_MS)) {
        this.picks.delete(id);
        this.families.delete(id);
      }
    }
  }
}

/** A repo and its worktree family (the main checkout for a linked worktree). */
function familyOf(repo: string): string[] {
  const family = repoFamily(repo);
  return family.length ? family : [repo];
}

/** The real attach: copies each picked reference onto the pin, stopping at the first that cannot go on (gone, or a full pin). */
export function pinAttacher(store: PinStore, refs: RefStore): (pinId: string, bankIds: readonly string[]) => Promise<AttachResult> {
  return async (pinId, bankIds) => {
    const pin = await store.get(pinId);
    if (!pin) return { attached: [], error: `pin ${pinId} finnes ikke lenger` };
    const attached: string[] = [];
    for (const id of bankIds) {
      const copy = await refs.copyForPin(id, pin.repo);
      if (!copy) return { attached, error: `referanse ${id} finnes ikke lenger i banken` };
      try {
        await store.addReference(pinId, copy);
        attached.push(id);
      } catch (error) {
        return { attached, error: error instanceof Error ? error.message : String(error) };
      }
    }
    return { attached };
  };
}
