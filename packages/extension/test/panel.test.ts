import { describe, expect, it } from "vitest";
import { clampPlace, defaultPlace, expiryLabel, normalizePlace, panelSize, snapPlace } from "@/lib/panel";

const viewport = { width: 1280, height: 800 };

describe("the library panel's place (plan §7.11)", () => {
  it("starts at the right edge, centred, and fits small windows", () => {
    expect(defaultPlace(viewport)).toEqual({ x: 1280 - 360 - 12, y: 110, collapsed: false });
    expect(panelSize({ width: 300, height: 200 })).toEqual({ width: 276, height: 240 });
  });

  it("snaps to an edge when let go near it, and stays where it is otherwise", () => {
    expect(snapPlace({ x: 30, y: 100, collapsed: false }, viewport)).toEqual({ x: 12, y: 100, collapsed: false });
    expect(snapPlace({ x: 890, y: 205, collapsed: false }, viewport)).toEqual({ x: 908, y: 208, collapsed: false });
    expect(snapPlace({ x: 400, y: 100, collapsed: false }, viewport)).toEqual({ x: 400, y: 100, collapsed: false });
    // The pill is smaller, so its right edge is further right.
    expect(snapPlace({ x: 1120, y: 400, collapsed: true }, viewport).x).toBe(1280 - 132 - 12);
  });

  it("is kept inside the window after a resize, and survives junk in storage", () => {
    expect(clampPlace({ x: 2000, y: -50, collapsed: false }, viewport)).toEqual({ x: 908, y: 12, collapsed: false });
    expect(normalizePlace({ x: "1", y: 2 }, viewport)).toEqual(defaultPlace(viewport));
    expect(normalizePlace({ x: Number.NaN, y: 2 }, viewport)).toEqual(defaultPlace(viewport));
    expect(normalizePlace({ x: 100, y: 100, collapsed: true }, viewport)).toEqual({ x: 100, y: 100, collapsed: true });
  });

  it("says when a reference expires", () => {
    const now = Date.parse("2026-11-29T12:00:00Z");
    expect(expiryLabel(null, now)).toEqual({ text: "beholdes", soon: false });
    expect(expiryLabel(now + 30 * 86_400_000, now)).toEqual({ text: "utløper om 30 d", soon: false });
    expect(expiryLabel(now + 3 * 86_400_000, now)).toEqual({ text: "utløper om 3 d", soon: true });
    expect(expiryLabel(now + 3600_000, now)).toEqual({ text: "utløper i dag", soon: true });
  });
});
