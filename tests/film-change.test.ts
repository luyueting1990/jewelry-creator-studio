import { describe, expect, it } from "vitest";
import { filmCheckQuestion, filmPrompt } from "@/lib/one-run";
import { joinFilter } from "@/lib/join-shots";
import { GREY_H, GREY_W, nudgeToMatch, sharedFrame } from "@/lib/reel-motion";

const base = { jewelry: "an earring", noModel: false, products: 1, steady: true, fixes: [] };
const shot = (prompt: string, seconds = 2) => ({ prompt, motion: "", seconds });

describe("filming a transformation", () => {
  it("is described only when a scene asks for one", () => {
    const plain = filmPrompt({ ...base, shots: [shot("She laughs"), shot("Close-up on her ear")] });
    expect(plain).not.toMatch(/THE CHANGE/);
    expect(plain).toMatch(/no morphing/);
    const text = filmPrompt({ ...base, shots: [shot("A hand holds a rose", 1), shot("The rose turns into the earring", 3), shot("Close-up on her ear")], match: true });
    expect(text).toMatch(/Shot 2 .*starts exactly as Image 2/);
    expect(text).toMatch(/halfway as in Image 3 .*finished as in Image 4/);
    expect(text).toMatch(/Shot 3 .*starts exactly as Image 5/);
    expect(text).toMatch(/Image 6 shows the real jewelry/);
    expect(text).toMatch(/Image 7 is a moment of the finished video/);
    expect(text).not.toMatch(/no morphing/);
  });
  it("tells the check that it is on purpose", () => {
    expect(filmCheckQuestion([shot("The rose turns into the earring")], "an earring", false)).toMatch(/PLANNED CHANGE: The rose becomes the earring/);
    expect(filmCheckQuestion([shot("She laughs")], "an earring", false)).toMatch(/turning into something else/);
  });
});

describe("joining two films", () => {
  const scene = (dx: number, dy: number) => Uint8Array.from({ length: GREY_W * GREY_H }, (_, p) => {
    const x = (p % GREY_W) - dx;
    const y = Math.floor(p / GREY_W) - dy;
    return 128 + 60 * Math.sin(x / 3.1) + 60 * Math.cos(y / 4.3 + x / 9);
  });
  it("moves a scene back when it sits a little off, and leaves other framings alone", () => {
    const n = nudgeToMatch(scene(0, 0), scene(2, -3))!;
    expect(n.x * GREY_W).toBeCloseTo(-2, 0);
    expect(n.y * GREY_H).toBeCloseTo(3, 0);
    expect(nudgeToMatch(scene(0, 0), scene(0, 0))).toBeUndefined();
    expect(nudgeToMatch(scene(0, 0), Uint8Array.from({ length: GREY_W * GREY_H }, (_, p) => (p * 97) % 251))).toBeUndefined();
  });
  it("knows which scenes share a frame", () => {
    expect(sharedFrame("Hard cut: same frame as shot 1, she is there now", 2)).toBe(0);
    expect(sharedFrame("Hard cut, same framing: she laughs", 1)).toBe(0);
    expect(sharedFrame("Close-up on her ear", 2)).toBe(-1);
  });
  it("gives only the new piece its own colors and position", () => {
    const f = joinFilter([{ file: "a", from: 0, seconds: 1 }, { file: "b", from: 0, seconds: 1, look: "piece1.cube", nudge: { x: 0.01, y: -0.02 } }], [], 720, 1280);
    const [one, two] = f.split(";");
    expect(one).not.toMatch(/lut3d|fillborders/);
    expect(two).toMatch(/crop=712:1254:0:26,pad=720:1280:8:0,fillborders=left=8:right=0:top=0:bottom=26:mode=mirror/);
    expect(two).toMatch(/lut3d=file=piece1\.cube/);
  });
});
