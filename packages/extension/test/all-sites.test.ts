import { describe, expect, it } from "vitest";
import { allSitesState } from "@/lib/all-sites";

describe("«Fang på alle sider» as the settings show it (#40)", () => {
  it("is on only when chosen and screenshots are allowed, as background registers the listener", () => {
    expect(allSitesState(true, true)).toBe("on");
    expect(allSitesState(false, true)).toBe("off");
    expect(allSitesState(false, false)).toBe("off");
  });

  it("is off without screenshots, though the choice is kept", () => {
    expect(allSitesState(true, false)).toBe("needs-screenshots");
  });

  it("waits for what it does not know yet", () => {
    expect(allSitesState(null, true)).toBe("unknown");
    expect(allSitesState(true, null)).toBe("unknown");
    expect(allSitesState(null, null)).toBe("unknown");
    // Not chosen is off whatever the permission is.
    expect(allSitesState(false, null)).toBe("off");
  });
});
