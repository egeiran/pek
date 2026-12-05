import { describe, expect, it } from "vitest";
import { busy, COUNTDOWN, runMotion, type Motion } from "@/lib/motion";
import { refHasInput } from "@/lib/ref-mode";

const noWait = () => Promise.resolve();

describe("«Ta opp bevegelse» (plan §7.11, #40)", () => {
  it("counts down, records, and shows the frames", async () => {
    const seen: Motion[] = [];
    const error = await runMotion({ set: (m) => seen.push(m), stopped: () => false, record: async () => ({ ok: true, data: { frames: 8 } }), wait: noWait });
    expect(error).toBeNull();
    expect(seen.map((m) => (m.state === "countdown" ? m.left : m.state))).toEqual([3, 2, 1, "recording", "done"]);
    expect(seen.at(-1)).toEqual({ state: "done", frames: 8 });
    expect(COUNTDOWN.from).toBe(3);
  });

  it("gives the error, so the box can ask for the key again", async () => {
    const seen: Motion[] = [];
    const error = await runMotion({ set: (m) => seen.push(m), stopped: () => false, record: async () => ({ ok: false, error: "not_invoked", message: "no" }), wait: noWait });
    expect(error).toBe("not_invoked");
    expect(seen.at(-1)).toEqual({ state: "error", error: "not_invoked" });
  });

  it("stops without recording when the box closes during the countdown", async () => {
    let recorded = false;
    let ticks = 0;
    const seen: Motion[] = [];
    const error = await runMotion({
      set: (m) => seen.push(m),
      stopped: () => ++ticks >= 2,
      record: async () => {
        recorded = true;
        return { ok: true, data: { frames: 8 } };
      },
      wait: noWait,
    });
    expect(error).toBeNull();
    expect(recorded).toBe(false);
    expect(seen.every((m) => m.state === "countdown")).toBe(true);
  });

  it("shows nothing more when the box went while it recorded", async () => {
    const seen: Motion[] = [];
    await runMotion({ set: (m) => seen.push(m), stopped: () => false, record: async () => "cancelled", wait: noWait });
    expect(seen.at(-1)).toEqual({ state: "recording" });
  });

  it("is busy while counting down or recording", () => {
    expect(busy({ state: "countdown", left: 2 })).toBe(true);
    expect(busy({ state: "recording" })).toBe(true);
    expect(busy({ state: "none" })).toBe(false);
    expect(busy({ state: "done", frames: 8 })).toBe(false);
    expect(busy({ state: "error", error: "unknown" })).toBe(false);
  });
});

describe("what closing a reference box throws away (#40)", () => {
  const empty = { note: "", more: [], motion: { state: "none" } };
  it("nothing for an empty box, or a note of spaces", () => {
    expect(refHasInput(null)).toBe(false);
    expect(refHasInput(empty)).toBe(false);
    expect(refHasInput({ ...empty, note: "  \n" })).toBe(false);
    expect(refHasInput({ ...empty, motion: { state: "error" } })).toBe(false);
  });
  it("a note, more pictures, or a motion recorded or on its way", () => {
    expect(refHasInput({ ...empty, note: "fin skygge" })).toBe(true);
    expect(refHasInput({ ...empty, more: [{}] })).toBe(true);
    expect(refHasInput({ ...empty, motion: { state: "done" } })).toBe(true);
    expect(refHasInput({ ...empty, motion: { state: "countdown" } })).toBe(true);
    expect(refHasInput({ ...empty, motion: { state: "recording" } })).toBe(true);
  });
});
