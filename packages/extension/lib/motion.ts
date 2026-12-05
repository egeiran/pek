// Motion as a filmstrip (plan §7.11): «Ta opp bevegelse» counts down (move the pointer over the element meanwhile),
// then hides Pek and records ~2 s. Shared by the boxes that offer it (the reference box now, the pin box with #40 F):
// each gives its own state and calls, so the countdown and its stops are the same everywhere.
import type { PekErrorCode, Result } from "./messages";

export type Motion =
  | { state: "none" }
  | { state: "countdown"; left: number }
  | { state: "recording" }
  | { state: "done"; frames: number }
  | { state: "error"; error: PekErrorCode };

export const COUNTDOWN = { from: 3, stepMs: 700 } as const;

/** Counting down or recording: Pek is (or is about to be) hidden, so the box waits. */
export function busy(motion: Motion): boolean {
  return motion.state === "countdown" || motion.state === "recording";
}

export interface MotionRun {
  /** Show the motion's state in the box. */
  set: (motion: Motion) => void;
  /** The box closed or started saving: stop, and show nothing more. */
  stopped: () => boolean;
  /** Hide Pek, record, show Pek again. "cancelled" when the box went meanwhile. */
  record: () => Promise<Result<{ frames: number }> | "cancelled">;
  wait?: (ms: number) => Promise<void>;
}

/** The countdown, then the recording. Gives the error, if any: on `not_invoked` the box shows the key again. */
export async function runMotion(run: MotionRun): Promise<PekErrorCode | null> {
  const wait = run.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  for (let left = COUNTDOWN.from; left > 0; left--) {
    run.set({ state: "countdown", left });
    await wait(COUNTDOWN.stepMs);
    if (run.stopped()) return null;
  }
  run.set({ state: "recording" });
  const result = await run.record();
  if (result === "cancelled") return null;
  run.set(result.ok ? { state: "done", frames: result.data.frames } : { state: "error", error: result.error });
  return result.ok ? null : result.error;
}
