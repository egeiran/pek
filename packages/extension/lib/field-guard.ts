/**
 * Pek's text fields (comment, reply, inline edit) live in an open shadow root, so a page script can
 * set their `value` without an event. React would take that value along with the user's next real
 * keystroke. So a change only counts when it is what the input event itself says it did: the
 * previous value with one range replaced by the event's own text (Chrome reports it in `data` for
 * typing, paste, drop and IME, already cut to `maxLength`), a line break, a deletion, or undo/redo
 * back to a value the field has had. Anything else is refused, and React puts the field back.
 * (`execCommand("insertText")` in a focused field still passes: it is a real edit, see plan §12.)
 */

/** What an input event inserted: text, "" for a deletion, "history" for undo/redo, null for what we can't check. */
export function insertedBy(event: { inputType?: string; data?: string | null; dataTransfer?: { getData(type: string): string } | null }): string | "history" | null {
  const type = event.inputType ?? "";
  switch (type) {
    case "insertText":
    case "insertCompositionText":
    case "insertFromPaste":
    case "insertFromDrop":
    case "insertFromYank":
    case "insertReplacementText":
      return event.data ?? event.dataTransfer?.getData("text/plain") ?? null;
    case "insertLineBreak":
    case "insertParagraph":
      return "\n";
    case "historyUndo":
    case "historyRedo":
      return "history";
    default:
      return type.startsWith("delete") ? "" : null;
  }
}

/** Whether `next` is `prev` with one range (possibly empty) replaced by `inserted`. */
export function isEditOf(prev: string, next: string, inserted: string): boolean {
  if (next.length < inserted.length) return false;
  let prefix = 0;
  const shortest = Math.min(prev.length, next.length);
  while (prefix < shortest && prev[prefix] === next[prefix]) prefix++;
  let suffix = 0;
  while (suffix < shortest && prev[prev.length - 1 - suffix] === next[next.length - 1 - suffix]) suffix++;
  // next = prev[0, a) + inserted + prev[b, end): the part before comes from the common prefix, the part after from the common suffix.
  const tail = (a: number) => next.length - a - inserted.length;
  for (let a = Math.max(0, next.length - inserted.length - suffix); a <= Math.min(prefix, next.length - inserted.length); a++) {
    if (prev.length - tail(a) >= a && next.startsWith(inserted, a)) return true;
  }
  return false;
}

/**
 * Whether a trusted change from `prev` to `next` is the user's own edit. `history`: values the field
 * has had (for undo/redo).
 */
export function isOwnEdit(prev: string, next: string, event: Parameters<typeof insertedBy>[0], history: readonly string[]): boolean {
  if (next === prev) return true;
  const inserted = insertedBy(event);
  if (inserted === null) return false;
  if (inserted === "history") return history.includes(next);
  return isEditOf(prev, next, inserted);
}

/**
 * Per field: the values it has had, so undo/redo can go back to them. Chrome undoes a whole run of
 * typing in one step (250 typed letters → back to empty, measured), so the first value always stays;
 * past `max`, the oldest after it go.
 */
export class FieldHistory {
  private readonly values = new Map<string, string[]>();
  constructor(private readonly max = 1000) {}

  get(key: string): readonly string[] {
    return this.values.get(key) ?? [];
  }

  remember(key: string, ...values: string[]): void {
    const list = this.values.get(key) ?? [];
    for (const value of values) {
      if (list.at(-1) === value) continue;
      list.push(value);
      if (list.length > this.max) list.splice(1, 1);
    }
    this.values.set(key, list);
  }

  forget(key: string): void {
    this.values.delete(key);
  }
}
