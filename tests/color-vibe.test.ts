import { describe, expect, it } from "vitest";
import { cubeFile, measureColors, toLab, toRgb, vibeChange, vibeWords } from "@/lib/color-vibe";

/** A made-up picture: greys from dark to bright with a tint, plus a patch of one strong color. */
function picture(low: number, high: number, tint: [number, number, number], patch: [number, number, number] = [180, 20, 30]) {
  const d: number[] = [];
  for (let i = 0; i < 2000; i++) {
    const v = low + ((high - low) * i) / 1999;
    d.push(...tint.map((t) => Math.min(255, Math.max(0, v * t))), 255);
  }
  for (let i = 0; i < 300; i++) d.push(...patch, 255);
  return d;
}

const neutral = measureColors([picture(10, 245, [1, 1, 1])]);
const warmFaded = measureColors([picture(60, 225, [1.06, 1, 0.86], [20, 60, 180])]);

describe("color vibe", () => {
  it("goes to Lab and back without changing the color", () => {
    for (const c of [[0.2, 0.5, 0.8], [1, 1, 1], [0, 0, 0], [0.9, 0.1, 0.2]] as [number, number, number][]) toRgb(...toLab(...c)).forEach((v, i) => expect(v).toBeCloseTo(c[i], 2));
  });

  it("leaves a video alone when it already has that vibe", () => {
    const same = vibeChange(neutral, neutral, 1);
    for (const c of [[0.2, 0.5, 0.8], [0.5, 0.5, 0.5], [0.8, 0.7, 0.6]] as [number, number, number][]) same(...c).forEach((v, i) => expect(v).toBeCloseTo(c[i], 2));
  });

  it("copies warmth and faded blacks, and more of them when stronger", () => {
    const grey = (amount: number) => vibeChange(neutral, warmFaded, amount)(0.5, 0.5, 0.5);
    const [r, , b] = grey(1);
    expect(r - b).toBeGreaterThan(0.05);
    expect(grey(0.4)[0] - grey(0.4)[2]).toBeLessThan(r - b);
    expect(vibeChange(neutral, warmFaded, 1)(0.06, 0.06, 0.06)[0]).toBeGreaterThan(0.08);
  });

  it("reads the tint mostly from the light, not from one colorful object", () => {
    const redThing = measureColors([picture(10, 245, [1, 1, 1], [200, 10, 20])]);
    const blueThing = measureColors([picture(10, 245, [1, 1, 1], [10, 20, 200])]);
    redThing.cast.forEach(([a, b], i) => {
      expect(Math.abs(a - blueThing.cast[i][0])).toBeLessThan(0.012);
      expect(Math.abs(b - blueThing.cast[i][1])).toBeLessThan(0.012);
    });
  });

  it("never swaps dark and bright, and stays within limits for a wild reference", () => {
    const wild = measureColors([picture(0, 40, [0.3, 1, 0.3])]);
    const change = vibeChange(neutral, wild, 1);
    let last = -1;
    for (let i = 0; i <= 20; i++) {
      const L = toLab(...change(i / 20, i / 20, i / 20))[0];
      expect(L).toBeGreaterThanOrEqual(last - 0.002);
      last = L;
    }
    const [r, g, b] = change(0.78, 0.55, 0.44); // skin
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
  });

  it("writes a table ffmpeg can read, red changing fastest", () => {
    const cube = cubeFile((r, g, b) => [r, g, b], 3).trim().split("\n");
    expect(cube[0]).toBe("LUT_3D_SIZE 3");
    expect(cube).toHaveLength(28);
    expect(cube[2]).toBe("0.50000 0.00000 0.00000");
  });

  it("says the vibe in words", () => {
    expect(vibeWords(warmFaded)).toMatch(/warm golden/);
    expect(vibeWords(warmFaded)).toMatch(/faded/);
    expect(vibeWords(neutral)).toMatch(/neutral white balance/);
  });
});

describe("the vibe in the finished cut", () => {
  it("is put on the whole video after the cuts, and only when one is picked", async () => {
    const { joinFilter } = await import("@/lib/join-shots");
    const pieces = [{ file: "in0.mp4", from: 0, seconds: 1 }, { file: "in0.mp4", from: 1, seconds: 1 }];
    expect(joinFilter(pieces, [], 720, 1280)).toMatch(/concat=n=2:v=1:a=0\[out\]$/);
    expect(joinFilter(pieces, [], 720, 1280, "vibe.cube")).toMatch(/concat=n=2:v=1:a=0\[cut\];\[cut\].*lut3d=file=vibe\.cube.*\[out\]$/);
  });
});
