import { beforeEach, describe, expect, it } from "vitest";
import { MAX_ROUNDS, stagePictures, type StageDeps } from "@/lib/stage";

/** A page 800 px high per window; each element 100 px high at its own place. */
function page(tops: number[], overrides: Partial<StageDeps> = {}) {
  let scroll = 0;
  const log: string[] = [];
  document.body.innerHTML = tops.map((_, i) => `<p id="p${i}"></p>`).join("");
  const els = tops.map((_, i) => document.getElementById(`p${i}`)!);
  const deps: StageDeps = {
    rectOf: (el) => ({ x: 0, y: tops[els.indexOf(el as HTMLElement)]! - scroll, width: 100, height: 100 }),
    viewport: () => ({ width: 1000, height: 800 }),
    take: async (shots) => {
      log.push(`take ${shots.map((shot) => shot.index).join(",")}`);
      return shots.map((shot) => shot.index);
    },
    stopped: () => false,
    scrollTo: (el) => {
      scroll = tops[els.indexOf(el as HTMLElement)]! - 350;
    },
    remember: () => {
      const before = scroll;
      return () => {
        scroll = before;
        log.push("restored");
      };
    },
    wait: async () => {},
    ...overrides,
  };
  return { els, deps, log, scroll: () => scroll };
}

describe("stagePictures (#35)", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("takes all that show in one screenshot, and never scrolls for them", async () => {
    const { els, deps, log } = page([0, 200, 400]);
    expect([...(await stagePictures(els, deps))]).toEqual([0, 1, 2]);
    expect(log).toEqual(["take 0,1,2"]);
  });

  it("scrolls to the rest a window at a time, takes the neighbours along, and puts the scroll back", async () => {
    const { els, deps, log, scroll } = page([0, 2000, 2200, 5000]);
    expect([...(await stagePictures(els, deps))].sort()).toEqual([0, 1, 2, 3]);
    expect(log).toEqual(["take 0", "take 1,2", "take 3", "restored"]);
    expect(scroll()).toBe(0);
  });

  it("puts the scroll back when a screenshot throws", async () => {
    const { els, deps, log, scroll } = page([0, 2000], {
      take: async (shots) => {
        if (shots[0]?.index !== 0) throw new Error("quota");
        return [0];
      },
    });
    await expect(stagePictures(els, deps)).rejects.toThrow("quota");
    expect(log).toEqual(["restored"]);
    expect(scroll()).toBe(0);
  });

  it("tries each once: one that never shows, or is gone from the page, goes without", async () => {
    const { els, deps, log } = page([0, 2000, 4000], { scrollTo: () => {} });
    els[2]!.remove();
    expect([...(await stagePictures(els, deps))]).toEqual([0]);
    expect(log).toEqual(["take 0", "restored"]);
  });

  it("scrolls to five windows at most, whatever is left", async () => {
    const { els, deps, log } = page([0, 2000, 4000, 6000, 8000, 10000, 12000, 14000]);
    expect((await stagePictures(els, deps)).size).toBe(1 + MAX_ROUNDS);
    expect(log.filter((line) => line.startsWith("take"))).toHaveLength(1 + 5);
  });

  it("stops between rounds when told to (Esc, another tab), and still puts the scroll back", async () => {
    let stopped = false;
    const { els, deps, log, scroll } = page([0, 2000, 4000], { wait: async () => void (stopped = true), stopped: () => stopped });
    expect([...(await stagePictures(els, deps))]).toEqual([0]);
    expect(log).toEqual(["take 0", "restored"]);
    expect(scroll()).toBe(0);
  });
});
