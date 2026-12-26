import { describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { closestFirst, cropArea, groupByOption, parseSpots } from "../lib/piece-photos";

const size = { w: 1000, h: 1500 };

describe("parseSpots", () => {
  it("keeps valid boxes and ignores broken ones", () => {
    const s = parseSpots({ photos: [{ photo: 0, piece: [100, 200, 400, 300], body: null, option: "gold" }, { photo: 1, piece: [5, 5, 5, 5] }, { photo: 9, piece: [0, 0, 9, 9] }] }, 2, ["Gold"]);
    expect(s).toEqual([{ piece: [100, 200, 400, 300], body: null, option: "Gold" }, { piece: null, body: null, option: null }]);
  });
  it("survives an answer that isn't a list", () => expect(parseSpots({}, 1)).toHaveLength(1));
});

describe("closestFirst", () => {
  it("puts the photo with the most real pixels on the piece first", () => {
    const spots = parseSpots([{ photo: 0, piece: [0, 0, 100, 50] }, { photo: 2, piece: [0, 0, 300, 50] }], 3);
    expect(closestFirst(spots, [size, size, size])).toEqual([2, 0, 1]);
  });
});

describe("cropArea", () => {
  it("stays inside the photo at the edges", () => {
    const a = cropArea([[900, 950, 1000, 1000]], size, 0.25);
    expect(a.left + a.width).toBeLessThanOrEqual(1000);
    expect(a.top + a.height).toBeLessThanOrEqual(1500);
    expect(a.width).toBeGreaterThan(50);
  });
});

describe("groupByOption", () => {
  it("gives a color without its own shop photo the photos that show it", () => {
    const spots = parseSpots([{ photo: 0, option: "Red" }, { photo: 1, option: "Red" }, { photo: 2, option: "Red" }], 3, ["Red", "Blue"]);
    expect(groupByOption([{ name: "Red", photo: null }, { name: "Blue", photo: 1 }], spots, [2, 1, 0])).toEqual([
      { name: "Red", photos: [2, 0] },
      { name: "Blue", photos: [1] },
    ]);
  });
});

describe("pieceReferences", () => {
  it("returns two zoomed crops and one true-size crop, and the plain photos when the AI fails", async () => {
    vi.resetModules();
    const generateJson = vi.fn().mockResolvedValueOnce({ photos: [{ photo: 0, piece: [400, 400, 600, 450], body: [100, 300, 420, 600] }, { photo: 1, piece: [300, 400, 700, 480], body: null }] }).mockRejectedValueOnce(new Error("busy"));
    vi.doMock("../lib/gemini", () => ({ generateJson }));
    const { pieceReferences } = await import("../lib/piece-photos");
    const photo = async (c: string) => new File([new Uint8Array(await sharp({ create: { width: 1000, height: 1500, channels: 3, background: c } }).jpeg().toBuffer())], "a.jpg", { type: "image/jpeg" });
    const refs = await pieceReferences("earring", [await photo("red"), await photo("tan")]);
    expect(refs.filter((r) => "inline_data" in r)).toHaveLength(3);
    expect(refs.flatMap((r) => ("text" in r ? [r.text] : [])).join(" ")).toContain("63% of the ear's height");
    expect(await pieceReferences("earring", [await photo("blue")])).toHaveLength(1);
  });
});
