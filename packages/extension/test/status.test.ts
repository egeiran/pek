// Which pins show as dots, what «Fjern» sets, and the «Pin #3 er fikset» toast (plan §7.5).
import type { Pin, PinStatus } from "@pek/shared";
import { describe, expect, it } from "vitest";
import { askToast, fixedToast, newlyAsking, newlyFixed, pickedUp, pinStateLabel, removedStatus, shownOnPage } from "@/lib/status";

const pin = (number: number, status: PinStatus, statusNote?: string) => ({ id: `p${number}`, number, status, statusNote }) as Pin;

describe("pin status on the page", () => {
  it("shows active pins, fixed ones only on request, done ones never", () => {
    for (const status of ["open", "in_progress", "needs_input"] as const) expect(shownOnPage(status, false)).toBe(true);
    expect(shownOnPage("fixed", false)).toBe(false);
    expect(shownOnPage("fixed", true)).toBe(true);
    for (const status of ["verified", "wontfix"] as const) expect(shownOnPage(status, true)).toBe(false);
  });

  it("«Fjern» verifies a fixed pin and drops anything else", () => {
    expect(removedStatus("fixed")).toBe("verified");
    for (const status of ["open", "in_progress", "needs_input"] as const) expect(removedStatus(status)).toBe("wontfix");
  });

  it("notices pins that just turned fixed, not ones that were already fixed or are new", () => {
    const before = [pin(1, "in_progress"), pin(2, "fixed"), pin(3, "open")];
    const after = [pin(1, "fixed", "Mindre padding"), pin(2, "fixed"), pin(3, "open"), pin(4, "fixed")];
    expect(newlyFixed(before, after).map((p) => p.number)).toEqual([1]);
    expect(newlyFixed([], after)).toEqual([]); // the first load is not news
  });

  it("words the toast for one pin (with its note) or several", () => {
    expect(fixedToast([pin(1, "fixed", "Mindre padding")])).toBe("Pin #1 er fikset: Mindre padding");
    expect(fixedToast([pin(1, "fixed")])).toBe("Pin #1 er fikset");
    expect(fixedToast([pin(1, "fixed", "x"), pin(3, "fixed"), pin(4, "fixed")])).toBe("Pin #1, #3 og #4 er fikset");
    expect(fixedToast([pin(2, "fixed", "y".repeat(200))])).toHaveLength("Pin #2 er fikset: ".length + 80);
  });
});

describe("questions from the agent", () => {
  const asking = (number: number, texts: string[], status: PinStatus = "needs_input") =>
    ({ id: `p${number}`, number, status, thread: texts.map((text, i) => ({ from: i % 2 ? "user" : "agent", text, at: "" })) }) as unknown as Pin;

  it("notices a new question, not an old one or a pin it has not seen before", () => {
    const before = [asking(1, [], "in_progress"), asking(2, ["Hvilken?"])];
    const after = [asking(1, ["Tallet eller kortet?"]), asking(2, ["Hvilken?"]), asking(3, ["Ny?"])];
    expect(newlyAsking(before, after).map((p) => p.number)).toEqual([1]);
    expect(newlyAsking([asking(1, ["a"])], [asking(1, ["a", "svar", "b"])]).map((p) => p.number)).toEqual([1]); // a follow-up
    expect(askToast(asking(1, ["Tallet eller hele kortet?"]))).toBe("#1: Tallet eller hele kortet?");
  });

  it("says when the hook has handed a pin to a session, before the agent says it works on it (#25)", () => {
    expect(pickedUp({ status: "open", delivered: true })).toBe(true);
    expect(pinStateLabel({ status: "open", delivered: true })).toBe("Plukket opp");
    // A queue pin (never delivered), and the states the agent sets itself, keep their own words.
    expect(pinStateLabel({ status: "open", delivered: false })).toBe("Åpen");
    expect(pinStateLabel({ status: "in_progress", delivered: true })).toBe("Agenten jobber");
    expect(pinStateLabel({ status: "needs_input", delivered: true })).toBe("Venter på deg");
    expect(pinStateLabel({ status: "fixed", delivered: true })).toBe("Fikset");
    // An answer from the page puts the pin back in play, undelivered: open again until the hook brings it.
    expect(pickedUp({ status: "open", delivered: false })).toBe(false);
  });
});
