import { describe, expect, it } from "vitest";
import { evenBorders, grow, matte, patchFill, parts, threads } from "../lib/blend";

const W = 160, H = 160;
type RGB = [number, number, number];
const SKIN: RGB = [190, 140, 110], HAIR: RGB = [20, 16, 16], BEAD: RGB = [20, 60, 200], STRING: RGB = [222, 190, 178];
function picture() {
  const px = new Uint8Array(W * H * 3);
  const put = (x: number, y: number, c: RGB) => { for (let k = 0; k < 3; k++) px[(y * W + x) * 3 + k] = c[k]; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) put(x, y, SKIN);
  return { px, put };
}
const at = (x: number, y: number) => y * W + x;

describe("taking a real piece out of its photo", () => {
  it("keeps beads and their clear string, and leaves the hair and skin between them behind", () => {
    const { px, put } = picture(), mask = new Uint8Array(W * H);
    for (let x = 0; x < W; x++) for (let y = 78; y < 82; y++) put(x, y, HAIR); // a dark hair right behind the string
    for (let y = 30; y < 131; y++) for (let x = 79; x < 81; x++) put(x, y, STRING);
    for (const cy of [30, 130]) for (let y = -12; y <= 12; y++) for (let x = -12; x <= 12; x++) if (x * x + y * y <= 144) put(80 + x, cy + y, BEAD);
    for (let y = 18; y < 143; y++) for (let x = 72; x < 88; x++) mask[at(x, y)] = 255; // a sloppy cut-out with skin and hair in it
    const { alpha } = matte(px, mask, W, H);
    expect(alpha[at(80, 30)]).toBe(255);
    expect(alpha[at(80, 130)]).toBe(255);
    expect(alpha[at(80, 60)]).toBeGreaterThan(150); // string
    expect(alpha[at(74, 60)]).toBeLessThan(40); // skin
    expect(alpha[at(74, 80)]).toBeLessThan(40); // hair
  });

  it("keeps a gold chain whole where it looks just like the skin", () => {
    const { px, put } = picture(), mask = new Uint8Array(W * H);
    for (let y = 10; y < 150; y++) for (let x = 78; x < 82; x++) put(x, y, y > 60 && y < 100 ? [193, 143, 111] : [230, 190, 90]);
    for (let y = 10; y < 150; y++) for (let x = 77; x < 83; x++) mask[at(x, y)] = 255;
    const open = matte(px, mask, W, H).alpha, whole = matte(px, mask, W, H, true).alpha;
    expect(open[at(80, 80)]).toBeLessThan(60);
    for (let y = 14; y < 146; y++) expect(Math.max(whole[at(79, y)], whole[at(80, y)]), `${y}`).toBeGreaterThan(200);
    expect(whole[at(72, 80)]).toBe(0);
    // The chain's own shadow, marked along with it, stays behind.
    for (let y = 10; y < 150; y++) for (let x = 82; x < 85; x++) { put(x, y, [120, 80, 62]); mask[at(x, y)] = 255; }
    const shade = matte(px, mask, W, H, true).alpha;
    for (const y of [40, 80, 120]) { expect(shade[at(83, y)], `${y}`).toBeLessThan(90); expect(shade[at(80, y)], `${y}`).toBeGreaterThan(200); }
  });

  it("finds a clear string that the cut-out missed, but not a loose hair", () => {
    const { px, put } = picture(), mask = new Uint8Array(W * H);
    for (let y = 40; y < 121; y++) { put(80, y, STRING); put(81, y, STRING); }
    for (let x = 100; x < 150; x++) put(x, 80, STRING); // touches nothing
    for (const cy of [34, 126]) for (let y = -8; y <= 8; y++) for (let x = -8; x <= 8; x++) { put(80 + x, cy + y, BEAD); mask[at(80 + x, cy + y)] = 255; }
    const all = threads(px, mask, W, H);
    expect(all[at(80, 80)]).toBe(255);
    expect(all[at(125, 80)]).toBe(0);
  });

  it("removes the AI's version and continues the lines behind it", () => {
    const { px, put } = picture(), mask = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) put(x, y, x % 8 < 4 ? [120, 70, 80] : [70, 40, 50]); // strands of hair
    for (let y = 60; y < 100; y++) for (let x = 60; x < 100; x++) { put(x, y, [255, 0, 0]); mask[at(x, y)] = 255; }
    const out = patchFill(px, mask, W, H);
    let red = 0, off = 0;
    for (let y = 64; y < 96; y++) for (let x = 60; x < 100; x++) {
      if (out[at(x, y) * 3] > 160) red++;
      off += Math.abs(out[at(x, y) * 3] - (x % 8 < 4 ? 120 : 70));
    }
    expect(red).toBe(0);
    expect(off / (32 * 40)).toBeLessThan(18);
  });

  it("grows, shrinks and separates shapes", () => {
    const m = new Uint8Array(W * H);
    for (let y = 50; y < 60; y++) for (let x = 50; x < 60; x++) m[at(x, y)] = 255;
    m[at(100, 20)] = 255;
    expect(grow(m, W, H, 3)[at(48, 55)]).toBe(255);
    expect(grow(m, W, H, -3)[at(51, 55)]).toBe(0);
    expect(grow(m, W, H, -3)[at(55, 55)]).toBe(255);
    expect(parts(m, W, H).map((p) => p.px.length)).toEqual([100, 1]);
  });
});

describe("clean edges", () => {
  const W = 200, H = 200;
  /** A gold square on a black dress; its mark is 5 pixels too wide, like one that was enlarged. */
  const cuff = () => {
    const px = new Uint8Array(W * H * 3), mask = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, gold = x >= 50 && x < 150 && y >= 50 && y < 150;
      px.set(gold ? [220, 190, 120] : [8, 8, 10], i * 3);
      if (x >= 45 && x < 155 && y >= 45 && y < 155) mask[i] = 255;
    }
    return { px, mask };
  };
  it("leaves the rim of the old picture behind when a small piece was enlarged", () => {
    const { px, mask } = cuff(), { alpha, color } = matte(px, mask, W, H, true, 2);
    const at = (x: number, y: number) => y * W + x;
    expect(alpha[at(100, 100)]).toBe(255);
    expect(alpha[at(54, 100)]).toBeGreaterThan(200); // the gold itself is not cut off
    expect(alpha[at(46, 100)]).toBeLessThan(40); // the dress is
    let dark = 0;
    for (let i = 0; i < alpha.length; i++) if (alpha[i] > 128 && color[i * 3] < 100) dark++;
    expect(dark).toBe(0);
  });
  it("turns a torn border back into one line", () => {
    const px = new Uint8Array(W * H * 3);
    const edge = (x: number) => 100 + (x % 8 < 4 ? 6 : -6);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) px.set(y < edge(x) ? [200, 140, 110] : [110, 112, 118], (y * W + x) * 3);
    evenBorders(px, new Uint8Array(W * H).fill(255), W, H, 15);
    const ends = Array.from({ length: 120 }, (_, k) => { let y = 60; while (px[(y * W + k + 40) * 3] > 155) y++; return y; });
    expect(Math.max(...ends) - Math.min(...ends)).toBeLessThan(5);
  });
  it("keeps the dark reflections of a thin silver vine, which are not a shadow on the skin", () => {
    const px = new Uint8Array(W * H * 3), mask = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, vine = x >= 94 && x < 106 && y >= 30 && y < 170;
      px.set(vine ? (x < 98 || (y >> 3) % 2 ? [225, 225, 228] : [70, 70, 74]) : [232, 190, 165], i * 3);
      if (vine) mask[i] = 255;
    }
    const { alpha } = matte(px, mask, W, H, true, 0.9);
    let kept = 0, all = 0;
    for (let y = 40; y < 160; y++) for (let x = 96; x < 104; x++) { all++; if (alpha[y * W + x] > 200) kept++; }
    expect(kept / all).toBeGreaterThan(0.97);
  });
  it("leaves no pale ring on a dark background next to skin", () => {
    const px = new Uint8Array(W * H * 3), hole = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      px.set(x < 90 ? [190, 130, 95] : [16, 15, 12], (y * W + x) * 3);
      if (Math.hypot(x - 95, y - 100) < 28) hole[y * W + x] = 255;
    }
    const out = patchFill(px, hole, W, H);
    let pale = 0;
    for (let y = 75; y < 125; y++) for (let x = 100; x < 125; x++) pale = Math.max(pale, out[(y * W + x) * 3]);
    expect(pale).toBeLessThan(26);
  });
});
