import { describe, expect, it } from "vitest";
import { aboutCamera, cameraFrame, cameraMove, cameraWish, changeMove, nearFrom, poseAt, type CameraKind } from "../lib/camera-move";

describe("what the words ask of the camera", () => {
  it.each([
    ["The camera slowly pushes in on the earring.", "in"],
    ["Zoom out until we see her shoulders", "out"],
    ["The camera pulls back", "out"],
    ["The camera pans to the left", "left"],
    ["Static camera, she breathes", "still"],
    ["She turns her wrist to the left and the stone catches the light", null],
    ["Close-up of her neck. Soft daylight.", null],
  ])("%s", (text, kind) => expect(cameraWish(text)).toBe(kind));
  it("comes closer when nothing is said, and changes only what a remark names", () => {
    expect(cameraMove("She breathes in gently")).toEqual({ kind: "in", speed: 1 });
    expect(changeMove({ kind: "left", speed: 1 }, "slower camera").kind).toBe("left");
    expect(changeMove({ kind: "left", speed: 1 }, "slower camera").speed).toBeLessThan(1);
    expect(changeMove({ kind: "in", speed: 1 }, "Zoom out instead").kind).toBe("out");
  });
  it("knows a remark about the camera from one about her", () => {
    for (const t of ["Slower push-in", "zoom out instead", "scene 2: the camera should pan left"]) expect(aboutCamera(t), t).toBe(true);
    for (const t of ["She turns her head slowly", "the camera follows her hand", "Warmer golden light", "the hand is too small"]) expect(aboutCamera(t), t).toBe(false);
  });
});

describe("moving only the camera", () => {
  const w = 216, h = 384, W = 180, H = 320;
  /** A person in the middle with a small checkered jewel on her; stripes behind. */
  const scene = () => {
    const px = new Uint8ClampedArray(w * h * 4), mask = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, her = x > 60 && x < 156, jewel = x >= 92 && x < 124 && y >= 200 && y < 232;
      px.set(jewel ? [255, ((x >> 2) + (y >> 2)) % 2 ? 200 : 40, 0, 255] : her ? [150, 100, 80, 255] : [20, 40, (y >> 4) % 2 ? 200 : 60, 255], i * 4);
      if (her) mask[i] = 255;
    }
    return { px, near: nearFrom(mask, w, h) };
  };
  it("never shows an edge of the picture, whatever the move, its length and the hand's sway", () => {
    // A picture with a white rim: none of it may ever be seen.
    const px = new Uint8ClampedArray(w * h * 4).fill(0);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) px.fill(255, (y * w + x) * 4, (y * w + x) * 4 + 4);
    for (const kind of ["in", "out", "left", "right", "still"] as CameraKind[]) for (const seconds of [0.5, 4, 8]) for (const seed of [1, 2, 5]) for (let k = 0; k <= 8; k++) for (const at of [{ x: 0.5, y: 0.5 }, { x: 0, y: 1 }]) {
      const f = cameraFrame(px, w, h, poseAt(kind, (k / 8) * seconds, seconds, seed, 2), at, null, 90, 160);
      let top = 0;
      for (let i = 0; i < f.length; i += 4) top = Math.max(top, f[i]);
      expect(top, `${kind} ${seconds}s ${seed} ${k} ${at.x}`).toBe(0);
    }
  });
  it("keeps the jewelry the same piece in every frame: only its place and size change, evenly", () => {
    const { px, near } = scene();
    const box = (f: Uint8ClampedArray) => { let x0 = W, x1 = 0, y0 = H, y1 = 0, n = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if (f[i] > 210 && f[i + 2] < 40) { n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } } return { w: x1 - x0 + 1, h: y1 - y0 + 1, n }; };
    const sizes = Array.from({ length: 9 }, (_, k) => box(cameraFrame(px, w, h, poseAt("in", k / 2, 4, 3), { x: 0.5, y: 0.56 }, near, W, H)));
    for (const s of sizes) { expect(Math.abs(s.w - s.h)).toBeLessThanOrEqual(2); expect(s.n / (s.w * s.h)).toBeGreaterThan(0.88); }
    expect(sizes[8].w).toBeGreaterThan(sizes[0].w); // it came closer
  });
  it("moves what is behind her less than her", () => {
    const { px, near } = scene();
    const a = cameraFrame(px, w, h, { zoom: 1.1, x: 0, y: -0.02, tilt: 0 }, { x: 0.5, y: 0.5 }, near, W, H), b = cameraFrame(px, w, h, { zoom: 1.1, x: 0, y: 0.02, tilt: 0 }, { x: 0.5, y: 0.5 }, near, W, H);
    const shift = (x: number, c: number, from: number, to: number) => { let best = 0, low = Infinity; for (let d = -8; d <= 8; d++) { let t = 0; for (let y = from; y < to; y++) t += Math.abs(a[((y + d) * W + x) * 4 + c] - b[(y * W + x) * 4 + c]); if (t < low) { low = t; best = d; } } return Math.abs(best); };
    // The jewel's own edges say how far she moved; the stripes at the side, how far the background did.
    expect(shift(8, 2, 40, 280)).toBeLessThan(shift(90, 0, 130, 230));
  });
  it("starts and ends in motion, without a jerk", () => {
    const z = Array.from({ length: 121 }, (_, k) => poseAt("in", k / 30, 4, 1).zoom), step = z.slice(1).map((v, i) => v - z[i]);
    expect(Math.min(...step)).toBeGreaterThan(0);
    expect(Math.max(...step) / Math.min(...step)).toBeLessThan(2);
  });
});
