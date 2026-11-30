// Pek's own icon (#26): checked-in PNGs from assets/*.svg (pnpm --filter e2e icons), found by WXT in public/icon.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// happy-dom gives import.meta.url an http: address; the package folder is where vitest runs.
const png = (size: number) => readFileSync(join(process.cwd(), "public/icon", `${size}.png`));

describe("icons", () => {
  it("has a PNG of the right size for every size Chrome asks for", () => {
    for (const size of [16, 32, 48, 128]) {
      const file = png(size);
      expect(file.subarray(1, 4).toString("latin1"), `${size}.png is a PNG`).toBe("PNG");
      // IHDR: width and height, big-endian, at bytes 16–23.
      expect([file.readUInt32BE(16), file.readUInt32BE(20)], `${size}.png`).toEqual([size, size]);
    }
  });
});
