import { afterEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { closeUpFromWornPhoto, frameAround } from "../lib/closeup";
import { heldOrLying } from "../lib/worn";
import type { JewelryType } from "../lib/brief";

// A product photo (blue skin) with a red piece in it, and an AI that paints everything green.
type Rect = { left: number; top: number; width: number; height: number };
const flat = (w: number, h: number, background: string) => sharp({ create: { width: w, height: h, channels: 3, background } }).png().toBuffer();
const url = (b: Buffer) => `data:image/png;base64,${b.toString("base64")}`;
const paint = async (w: number, h: number, back: string, front: string, r: Rect) =>
  sharp(await flat(w, h, back)).composite([{ input: await flat(r.width, r.height, front), left: r.left, top: r.top }]).png().toBuffer();

async function run(type: JewelryType, W: number, H: number, piece: Rect, body: Rect, fillFails = false) {
  vi.stubEnv("FAL_KEY", "test");
  const calls: { u: string; prompt: string }[] = [];
  vi.stubGlobal("fetch", async (u: string, init: RequestInit) => {
    const { prompt } = JSON.parse(String(init.body)) as { prompt: string };
    calls.push({ u, prompt });
    if (u.includes("sam")) return new Response(JSON.stringify({ image: { url: url(await paint(W, H, "#000000", "#ffffff", prompt.includes("wearing it") ? body : piece)) } }), { status: 200 });
    if (fillFails) return new Response(JSON.stringify({ detail: "flagged by a content checker" }), { status: 422 });
    return new Response(JSON.stringify({ images: [{ url: url(await flat(864, 1536, "#00ff00")) }] }), { status: 200 });
  });
  const photo = (await paint(W, H, "#0000ff", "#ff0000", piece)).toString("base64");
  const out = await closeUpFromWornPhoto({ mime_type: "image/png", data: photo }, "a street", type);
  const { data, info } = await sharp(Buffer.from(out.split(",")[1], "base64")).raw().toBuffer({ resolveWithObject: true });
  // How much of the picture is the real piece, and where it starts and ends.
  let red = 0, x0 = info.width, x1 = 0, y0 = info.height, y1 = 0;
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
    const i = (y * info.width + x) * 3;
    if (data[i] > 200 && data[i + 1] < 60 && data[i + 2] < 60) { red++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  }
  return { size: [info.width, info.height], red, box: { x0, x1, y0, y1 }, corner: [...data.subarray(0, 3)], calls };
}

describe("close-ups with the real piece", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  const cases: [JewelryType, number, number, Rect, Rect][] = [
    ["earring", 540, 960, { left: 220, top: 380, width: 60, height: 300 }, { left: 180, top: 300, width: 160, height: 160 }], // the stem hangs below the ear mask
    ["ring", 1000, 1000, { left: 700, top: 480, width: 60, height: 40 }, { left: 300, top: 300, width: 600, height: 500 }],
    ["bracelet", 1200, 800, { left: 300, top: 300, width: 420, height: 90 }, { left: 0, top: 200, width: 1200, height: 400 }],
    ["necklace", 1200, 800, { left: 100, top: 300, width: 1000, height: 300 }, { left: 0, top: 0, width: 1200, height: 700 }], // wider than a 9:16 window
  ];
  it.each(cases)("%s: the whole piece from the photo is in the picture, untouched", async (type, W, H, piece, body) => {
    const r = await run(type, W, H, piece, body);
    expect(r.size).toEqual([864, 1536]);
    // Same proportions, nothing cut off: the red box has the piece's own shape and is completely filled.
    const w = r.box.x1 - r.box.x0 + 1, h = r.box.y1 - r.box.y0 + 1;
    expect(Math.abs(w / h / (piece.width / piece.height) - 1)).toBeLessThan(0.12);
    expect(r.red / (w * h)).toBeGreaterThan(0.95);
    expect(r.box.x0).toBeGreaterThan(5);
    expect(r.box.x1).toBeLessThan(858);
    expect(r.calls.some((c) => c.u.includes("flux-pro"))).toBe(false); // refuses close-ups that are mostly skin
    expect(r.calls.at(-1)!.prompt).toContain(`the ${type}`);
  });

  it("throws when the AI refuses the photo, so the user hears about it", async () => {
    const [, W, H, piece, body] = cases[1];
    await expect(run("ring", W, H, piece, body, true)).rejects.toThrow("flagged");
  });

  it("goes past the photo's edge only when the piece needs it", () => {
    const small = frameAround(1200, 800, { x0: 500, y0: 300, x1: 700, y1: 500 }, { x0: 550, y0: 350, x1: 650, y1: 450 });
    expect(small.top).toBe(0);
    expect(small.height).toBe(800);
    const wide = frameAround(1200, 800, { x0: 0, y0: 0, x1: 1199, y1: 699 }, { x0: 100, y0: 300, x1: 1099, y1: 599 });
    expect(wide.top).toBeLessThan(0);
    expect(wide.width / wide.height).toBeCloseTo(9 / 16, 2);
  });

  it("knows when the jewelry is not being worn", () => {
    for (const t of ["Close-up: a hand holds the ring up to the light", "Macro of the necklace lying on a stone", "Close-up of the bracelet in an open palm", "She holds up the earring"]) expect(heldOrLying(t), t).toBe(true);
    for (const t of ["Close-up of her ear, she wears the earring and there is no hand", "Close-up of her hand, the ring catches the sun", "Macro of the necklace on her neck", "Close-up of her wrist, the bracelet moves", "She slowly turns her head and the earring swings", "Close-up, she holds her hair back, the earring shines"]) expect(heldOrLying(t), t).toBe(false);
  });
});
