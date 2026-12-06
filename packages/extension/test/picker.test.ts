import type { SessionInfo } from "@pek/shared";
import { describe, expect, it } from "vitest";
import { ago, deliveryLabel, nextPermission, pickerOptions, pinsLabel, sessionMeta, sessionPrompt, sessionTitle } from "@/lib/picker";

const session = (overrides: Partial<SessionInfo> = {}): SessionInfo => ({
  sessionId: "9d2c51f1-e362-4ed1-9c22-9d1ef699f30c",
  kind: "interactive",
  cwd: "/r",
  ...overrides,
});

describe("send picker", () => {
  it("offers the sessions first (daemon order), then a new Terminal session", () => {
    const options = pickerOptions([session({ name: "a" }), session({ name: "b" })]);
    expect(options.map((o) => (o.kind === "session" ? o.session.name : o.kind))).toEqual(["a", "b", "terminal"]);
    expect(pickerOptions([])).toEqual([{ kind: "terminal" }]);
    // Background sessions are not offered yet (plan §7.6).
    expect(pickerOptions([session({ kind: "background", name: "bg" })])).toEqual([{ kind: "terminal" }]);
  });

  it("cycles permission modes without ever offering bypass", () => {
    expect(nextPermission("auto")).toBe("acceptEdits");
    expect(nextPermission("acceptEdits")).toBe("manual");
    expect(nextPermission("manual")).toBe("auto");
    expect(nextPermission("plan")).toBe("auto");
  });

  it("describes a session briefly", () => {
    const now = 10 * 60 * 60 * 1000;
    expect(sessionTitle(session({ name: "slips-9d" }))).toBe("slips-9d");
    expect(sessionTitle(session())).toBe("Økt 9d2c51f1");
    expect(sessionMeta(session({ status: "idle", lastPromptAt: now - 3 * 60_000 }), now)).toBe("terminal · ledig · aktiv 3 min siden");
    expect(sessionMeta(session({ kind: "background", status: "busy", startedAt: now - 2 * 3600_000 }), now)).toBe("bakgrunn · jobber · startet 2 t siden");
    expect(sessionMeta(session({ kind: "unknown" }), now)).toBe("annen app");
    expect(ago(now - 10_000, now)).toBe("nå");
  });

  it("tells sessions in the same repo apart by title and last prompt, keeping Claude's name at the end", () => {
    const now = 10 * 60 * 60 * 1000;
    const named = session({ name: "butikk-40", title: "Lua-farge", lastPrompt: "hvilken farge har lua", status: "waiting", lastActiveAt: now - 60_000 });
    expect(sessionTitle(named)).toBe("Lua-farge");
    expect(sessionPrompt(named)).toBe("«hvilken farge har lua»");
    expect(sessionMeta(named, now)).toBe("terminal · venter på svar · aktiv 1 min siden · butikk-40");
    // A Pek-launched session: its title is its name, so the name is not repeated.
    expect(sessionMeta(session({ name: "Pek #7", title: "Pek #7", startedAt: now - 120_000 }), now)).toBe("terminal · startet 2 min siden");
    expect(sessionPrompt(session())).toBeUndefined();
    expect(sessionPrompt(session({ lastPrompt: "x".repeat(200) }))).toHaveLength(82);
    expect(ago(now - 3 * 86_400_000, now)).toBe("3 d siden");
  });
});

describe("where a sent pin is", () => {
  it("names the session, never shows its id, and says when the session is gone", () => {
    expect(deliveryLabel(false, "Pek #3", true)).toBe("i kø hos «Pek #3»");
    expect(deliveryLabel(true, "Pek #3", true)).toBe("levert til «Pek #3»");
    expect(deliveryLabel(true, undefined, true)).toBe("levert");
    expect(deliveryLabel(false, undefined, true)).toBe("i kø hos en økt som ikke kjører lenger");
    expect(deliveryLabel(false, undefined, false)).toBe("i kø"); // not looked up yet
  });

  it("adds what the session does now, when Claude Code says (#25)", () => {
    expect(deliveryLabel(true, "Pek #3", true, "busy")).toBe("levert til «Pek #3» · jobber");
    expect(deliveryLabel(true, "Pek #3", true, "waiting")).toBe("levert til «Pek #3» · venter på svar");
    expect(deliveryLabel(false, "Pek #3", true, "idle")).toBe("i kø hos «Pek #3» · ledig");
    expect(deliveryLabel(true, undefined, true, "busy")).toBe("levert · jobber");
    // A session that is gone has no state to report.
    expect(deliveryLabel(false, undefined, true, undefined)).toBe("i kø hos en økt som ikke kjører lenger");
  });
});

describe("the pins the picker sends (#31)", () => {
  it("names up to four, then counts them", () => {
    expect(pinsLabel([3])).toBe("#3");
    expect(pinsLabel([3, 4])).toBe("#3 og #4");
    expect(pinsLabel([3, 4, 5])).toBe("#3, #4 og #5");
    expect(pinsLabel([1, 2, 3, 4, 5, 6, 7])).toBe("7 pins");
  });
});
