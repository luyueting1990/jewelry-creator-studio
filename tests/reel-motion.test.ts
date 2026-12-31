import { describe, expect, it } from "vitest";
import { joinFilter, lines } from "@/lib/join-shots";
import { GREY_H, GREY_W, measureReel, movesForPlan, shotStarts } from "@/lib/reel-motion";

/** A made-up scene: soft shapes that differ per `scene`, seen by a camera moved by (dx, dy) pixels. */
function frame(scene: number, dx = 0, dy = 0): Uint8Array {
  const f = new Uint8Array(GREY_W * GREY_H);
  for (let y = 0; y < GREY_H; y++) {
    for (let x = 0; x < GREY_W; x++) {
      const u = x - dx;
      const v = y - dy;
      f[y * GREY_W + x] = 128 + 60 * Math.sin(u / (5 + scene) + scene * 2) * Math.cos(v / (7 - scene * 1.5)) + 40 * Math.sin((u + v * (scene + 1)) / 11);
    }
  }
  return f;
}

describe("measuring a Reel", () => {
  const fps = 20;
  it("finds every hard cut on the right frame and nothing else", () => {
    const frames = [...Array(14).fill(0), ...Array(20).fill(1), ...Array(30).fill(2)].map((s) => frame(s));
    const m = measureReel(frames, fps);
    expect(m.cuts.map((c) => c.time)).toEqual([0.7, 1.7]);
    expect(m.cuts.every((c) => c.path.length === 0)).toBe(true); // the camera never moved
    expect(m.seconds).toBe(3.2);
  });
  it("does not call a fast camera move a cut", () => {
    expect(measureReel(Array.from({ length: 40 }, (_, i) => frame(0, 0, 6 * Math.sin(i / 2))), fps).cuts).toEqual([]);
  });
  it("measures the camera dip around a cut", () => {
    // Down 10 pixels and most of the way back up, then a cut while it still settles.
    const dip = [0, 0, 2, 5, 8, 10, 10, 8, 5];
    const settle = [3, 1, 0, 0, 0, 0, 0, 0];
    const m = measureReel([...dip.map((d) => frame(0, 0, d)), ...settle.map((d) => frame(1, 0, d))], fps);
    expect(m.cuts).toHaveLength(1);
    const y = m.cuts[0].path.map((p) => p.y * GREY_H);
    expect(Math.max(...y)).toBeGreaterThan(8.5);
    expect(Math.max(...y)).toBeLessThan(11.5);
    expect(Math.abs(y[y.length - 1])).toBeLessThan(0.5); // ends at rest
  });
  it("reads very short or empty videos without failing", () => {
    expect(measureReel([], fps).cuts).toEqual([]);
    expect(measureReel([frame(0)], fps).cuts).toEqual([]);
  });
});

describe("using the measurements", () => {
  const path = [{ dt: -0.1, x: 0, y: 0.05 }, { dt: 0, x: 0, y: 0.02 }];
  const measure = { seconds: 8, cuts: [{ time: 0.7, path }, { time: 3, path: [] }] };
  it("puts each movement on the nearest join, and none where the user moved the cut", () => {
    expect(movesForPlan([0.7, 2.4, 2], measure)).toEqual([path, []]);
    expect(movesForPlan([1.6, 2, 2], measure)).toEqual([[], []]);
    expect(movesForPlan([2, 2], null)).toEqual([[]]);
  });
  it("starts every shot at the cut the film really has", () => {
    const film = { seconds: 9, cuts: [{ time: 1.2, path: [] }, { time: 3.4, path: [] }] };
    expect(shotStarts([0, 1, 3.1, 6], film)).toEqual([0, 1.2, 3.4, 6]);
  });
});

describe("joining shots", () => {
  const pieces = [{ file: "a", from: 0, seconds: 0.7 }, { file: "a", from: 1.2, seconds: 2 }];
  it("cuts to the exact length, even under a second", () => {
    const f = joinFilter(pieces, [], 720, 1280);
    expect(f).toContain("trim=start=0:duration=0.7");
    expect(f).toContain("trim=start=1.2:duration=2");
    expect(f).toContain("concat=n=2");
    expect(f).not.toContain("tmix"); // a steady Reel stays steady
  });
  it("replays the camera movement without ever showing an edge", () => {
    const f = joinFilter(pieces, [[{ dt: -0.4, x: 0, y: 0 }, { dt: -0.2, x: 0.01, y: 0.3 }, { dt: 0, x: 0, y: 0.1 }, { dt: 0.2, x: 0, y: 0 }]], 720, 1280);
    const [, zw, zh] = f.match(/scale=(\d+):(\d+):flags=bicubic/)!.map(Number);
    expect(zh / 1280).toBeLessThanOrEqual(1.151); // a wild shake is calmed, not copied into a big zoom
    for (const [, axis, expr] of f.matchAll(/crop=720:1280:x='([^']+)':y='([^']+)'/g)) {
      const at = (e: string, t: number) => new Function("t", "clip", "lt", `return ${e.replace(/if\(/g, "iff(").replace(/iff\(/g, "((a,b,c)=>a?b:c)(")}`)(t, (v: number, a: number, b: number) => Math.min(b, Math.max(a, v)), (a: number, b: number) => a < b);
      for (let t = 0; t <= 2; t += 0.05) {
        expect(at(axis, t)).toBeGreaterThanOrEqual(-0.5);
        expect(at(axis, t)).toBeLessThanOrEqual(zw - 720 + 0.5);
        expect(at(expr, t)).toBeGreaterThanOrEqual(-0.5);
        expect(at(expr, t)).toBeLessThanOrEqual(zh - 1280 + 0.5);
      }
    }
  });
  it("writes a line between points", () => {
    expect(lines([[0, 5]])).toBe("5");
    expect(lines([[0, 0], [1, 10]])).toBe("0+(10)*clip(t-0,0,1)");
  });
});
