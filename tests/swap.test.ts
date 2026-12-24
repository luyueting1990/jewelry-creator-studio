import { describe, expect, it } from "vitest";
import { components } from "../lib/swap";

describe("components", () => {
  it("finds separate regions, largest first, and drops tiny ones", () => {
    const w = 10, h = 6;
    const px = new Uint8Array(w * h);
    const fill = (x0: number, y0: number, x1: number, y1: number) => {
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) px[y * w + x] = 255;
    };
    fill(0, 0, 1, 1); // 4 px
    fill(5, 1, 8, 4); // 16 px
    px[9 * 1 + 50] = 255; // 1 px noise
    const out = components(px, w, h, 3);
    expect(out.length).toBe(2);
    expect(out[0]).toMatchObject({ x0: 5, y0: 1, x1: 8, y1: 4, area: 16 });
    expect(out[1]).toMatchObject({ x0: 0, y0: 0, x1: 1, y1: 1, area: 4 });
  });
  it("does not wrap around the row edge", () => {
    const w = 4, h = 2;
    const px = new Uint8Array([0, 0, 0, 255, 255, 0, 0, 0]);
    expect(components(px, w, h, 1).length).toBe(2);
  });
});
