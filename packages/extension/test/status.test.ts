// Which pins show as dots, what «Fjern» sets, and the «Pin #3 er fikset» toast (plan §7.5).
import type { Pin, PinStatus } from "@pek/shared";
import { describe, expect, it } from "vitest";
import { contactProblemAfter, libraryErrorAfter, askToast, fixedToast, newlyAsking, newlyFixed, pickedUp, pinStateLabel, removedStatus, shownOnPage } from "@/lib/status";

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

describe("what the agent did since the last poll (#40)", () => {
  const by = (number: number, status: PinStatus, statusBy: "user" | "agent", statusNote?: string) => ({ id: `p${number}`, number, status, statusBy, statusNote }) as Pin;

  it("counts a pin the agent marked verified straight away as fixed, never the user's «Fjern»", () => {
    const before = [by(1, "in_progress", "agent"), by(2, "fixed", "agent"), by(3, "open", "user")];
    const after = [by(1, "verified", "agent"), by(2, "verified", "user"), by(3, "verified", "user")];
    expect(newlyFixed(before, after).map((p) => p.number)).toEqual([1]);
  });

  it("tells of the agent's «avvist», with its note, and not of the user's own", async () => {
    const { newlyRejected, rejectToast } = await import("@/lib/status");
    const before = [by(1, "in_progress", "agent"), by(2, "open", "user"), by(3, "wontfix", "agent")];
    const after = [by(1, "wontfix", "agent", "Fonten kommer fra temaet"), by(2, "wontfix", "user"), by(3, "wontfix", "agent")];
    const rejected = newlyRejected(before, after);
    expect(rejected.map((p) => p.number)).toEqual([1]);
    expect(rejectToast(rejected[0]!)).toBe("Agenten avviste #1: Fonten kommer fra temaet");
    expect(rejectToast({ number: 4 })).toBe("Agenten avviste #4");
    expect(newlyRejected([], after)).toEqual([]); // the first load is not news
  });
});

describe("the daemon contact on every surface (#40)", () => {
  it("shows the problem background found, and clears it when the daemon answers", () => {
    expect(contactProblemAfter(null, "daemon_down")).toBe("daemon_down");
    expect(contactProblemAfter("daemon_down", null)).toBeNull();
    expect(contactProblemAfter("daemon_down", "bad_token")).toBe("bad_token");
  });

  it("keeps «for gammel» until its version is checked: an answer says nothing about the version", () => {
    expect(contactProblemAfter("old_daemon", null)).toBe("old_daemon");
    expect(contactProblemAfter("old_daemon", "daemon_down")).toBe("daemon_down");
  });

  it("in the library: a contact problem replaces any error, and only a contact problem is cleared by an answer", () => {
    expect(libraryErrorAfter(null, "no_token")).toBe("no_token");
    expect(libraryErrorAfter("daemon_down", null)).toBeNull();
    expect(libraryErrorAfter("bank_full", null)).toBe("bank_full");
    expect(libraryErrorAfter("bank_full", "daemon_down")).toBe("daemon_down");
  });
});
