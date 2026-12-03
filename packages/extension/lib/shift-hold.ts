// ⇧ held while a pin or reference is being written (#35, plan §7.13): the box goes see-through, which says that more
// can be picked. A capital letter is also ⇧, and the cursor is in the field, so a short press, or one that another key
// comes in, is typing. Pure, so it is unit-tested; the overlay and the capture UI both use it.

/** Longer than the ⇧ of a capital letter, short enough to be felt as «when I hold it». */
export const HOLD_MS = 220;

export class ShiftHold {
  private state: "up" | "waiting" | "held" | "typing" = "up";
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly change: (held: boolean) => void,
    private readonly delay = HOLD_MS,
  ) {}

  /** ⇧ went down. */
  down(): void {
    if (this.state !== "up") return;
    this.state = "waiting";
    this.timer = setTimeout(() => {
      this.state = "held";
      this.change(true);
    }, this.delay);
  }

  /** Another key while ⇧ is down: a capital letter, a selection with the arrows. Typing until ⇧ is let go. */
  typed(): void {
    if (this.state === "up") return;
    clearTimeout(this.timer);
    const was = this.state;
    this.state = "typing";
    if (was === "held") this.change(false);
  }

  /** The pointer moved over the page with ⇧ down. Not seen going down (another window had the keys): held. */
  moved(): void {
    if (this.state !== "up") return;
    this.state = "held";
    this.change(true);
  }

  /** ⇧ is up (let go, the window lost the keys, or a move without it). */
  up(): void {
    clearTimeout(this.timer);
    const was = this.state;
    this.state = "up";
    if (was === "held") this.change(false);
  }
}
