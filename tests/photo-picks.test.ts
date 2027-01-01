import { afterEach, describe, expect, it, vi } from "vitest";
import { bestWorn, lookQuestion, pickOptions, pickPhotos, readLooks, type PhotoLook } from "../lib/photo-picks";
import { readProductPage } from "../lib/product-link";

const look = (n: number, o: Partial<PhotoLook> = {}): PhotoLook => ({ n, shows: true, worn: false, whole: true, size: 40, sharp: true, options: [], ...o });

describe("picking the best photos of a shop page", () => {
  it("finds a good photo wherever it is, and leaves out the other piece of the set", () => {
    // A ring and bracelet set: the ring first, the best bracelet photo is the fifth.
    const looks = [look(0, { shows: false }), look(1, { shows: false, worn: true }), look(2, { size: 30 }), look(3, { worn: true, size: 15 }), look(4, { worn: true, size: 52 }), look(5, { shows: false }), look(6, { size: 70 }), look(7, { worn: true, size: 60, sharp: false })];
    expect(pickPhotos(looks)).toEqual([6, 4, 3, 2]); // alone first, then worn
  });

  it("makes the close-up from the largest whole piece somebody wears", () => {
    expect(bestWorn([look(0, { worn: true, size: 12 }), look(1, { size: 90 }), look(2, { worn: true, size: 48 }), look(3, { worn: true, size: 70, whole: false }), look(4, { worn: true, size: 80, sharp: false }), look(5, { worn: true, shows: false, size: 90 })])).toBe(2);
    expect(bestWorn([look(0), look(1)])).toBe(-1);
  });

  it("keeps to the color the seller picked", () => {
    const looks = [look(0, { options: ["Set in Gold", "Bracelet in Gold"] }), look(1, { worn: true, options: ["Set in Silver", "Bracelet in Silver"] }), look(2, { worn: true, options: ["bracelet in gold "] }), look(3, { shows: false, options: [] })];
    expect(pickPhotos(looks, "Bracelet in Gold")).toEqual([0, 2]);
    expect(pickOptions(looks, [{ name: "Earrings in Gold", index: 3 }, { name: "Set in Gold", index: 0 }, { name: "Bracelet in Gold", index: -1 }, { name: "Bracelet in Silver", index: -1 }], "bracelet")).toEqual([
      { name: "Set in Gold", photos: [0] },
      { name: "Bracelet in Gold", photos: [0, 2] },
      { name: "Bracelet in Silver", photos: [1] },
    ]);
  });

  it("works without the reader: the shop's own photo of each color", () => {
    expect(pickOptions(null, [{ name: "Gold", index: 2 }, { name: "Silver", index: 0 }, { name: "Rose", index: -1 }], "ring")).toEqual([{ name: "Gold", photos: [2] }, { name: "Silver", photos: [0] }]);
  });

  it("doesn't trust an answer that makes no sense", () => {
    expect(readLooks({ photos: [{ n: 0 }] }, 6)).toBeNull();
    expect(readLooks("no", 2)).toBeNull();
    expect(readLooks({ photos: [{ n: 0, shows: true, worn: true, box: [0, 0, 400, 100] }, { n: 1, shows: "?" }, { n: 9 }] }, 2)).toHaveLength(2);
    expect(readLooks([{ n: "0", shows: "true", worn: "false", box: ["100", 200, 650, 400] }, { n: "1", shows: "false", box: null }], 2)?.map((l) => [l.n, l.shows, l.worn, l.size])).toEqual([[0, true, false, 55], [1, false, false, 0]]);
    expect(readLooks({ result: [{ shows: true }, { shows: false }] }, 2)?.map((l) => l.n)).toEqual([0, 1]); // no numbers: in order
    expect(readLooks([{ photos: [{ n: 0 }, { n: 1 }] }], 2)).toHaveLength(2);
    expect(lookQuestion("bracelet", 9, "Rose", [])).not.toContain("options");
    expect(lookQuestion("bracelet", 9, "Rose", ["Gold", "Silver"])).toContain("options");
  });
});

describe("reading a shop page", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("brings in every photo, and versions without a photo of their own", async () => {
    const images = Array.from({ length: 12 }, (_, i) => `//www.shop.com/cdn/shop/files/${i}.jpg?v=1`);
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (u: URL | string) => {
      asked.push(String(u));
      if (String(u).endsWith(".js")) return new Response(JSON.stringify({ title: "Cuff", images, variants: [{ title: "Set in Gold", featured_image: { src: images[4] } }, { title: "Bracelet in Gold", featured_image: null }, { title: "Set in Silver", featured_image: { src: images[0] } }] }));
      return new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/jpeg" } });
    });
    const page = await readProductPage(new URL("https://www.shop.com/products/cuff"));
    expect(page.images).toHaveLength(12);
    expect(page.variants.map((v) => v.name)).toEqual(["Set in Gold", "Set in Silver", "Bracelet in Gold"]);
    expect(page.variants[2].index).toBe(-1);
    expect(asked.filter((u) => u.includes("width=2000"))).toHaveLength(12);
  });
});
