// Pek hides itself for a screenshot and must always come back (plan §12: an exception used to leave it hidden).
import { describe, expect, it, vi } from "vitest";
import { whileHidden } from "@/lib/send";

describe("whileHidden", () => {
  it("hides, runs, and shows again with the result", async () => {
    const hide = vi.fn();
    const result = await whileHidden(hide, async () => ({ ok: true as const, data: 3 }));
    expect(result).toEqual({ ok: true, data: 3 });
    expect(hide.mock.calls).toEqual([[true], [false]]);
  });

  it("shows again when the work throws, and turns the throw into an error the draft can show", async () => {
    const hide = vi.fn();
    const result = await whileHidden(hide, async () => {
      throw new Error("detached element");
    });
    expect(result).toEqual({ ok: false, error: "unknown", message: "detached element" });
    expect(hide.mock.calls).toEqual([[true], [false]]);
  });
});
