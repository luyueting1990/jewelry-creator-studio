import { afterEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { closeUpFromWornPhoto } from "../lib/closeup";

// A product photo (blue) with a red "earring" in the middle, and an AI that paints everything green.
const W = 540, H = 960;
const box = { left: 220, top: 380, width: 100, height: 200 };
const flat = (w: number, h: number, background: string) => sharp({ create: { width: w, height: h, channels: 3, background } }).png().toBuffer();
const url = (b: Buffer) => `data:image/png;base64,${b.toString("base64")}`;
async function photo() {
  return (await sharp(await flat(W, H, "#0000ff")).composite([{ input: await flat(box.width, box.height, "#ff0000"), left: box.left, top: box.top }]).png().toBuffer()).toString("base64");
}
async function mask() {
  return url(await sharp(await flat(W, H, "#000000")).composite([{ input: await flat(box.width, box.height, "#ffffff"), left: box.left, top: box.top }]).png().toBuffer());
}

describe("close-ups with the real earring", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it("keeps the earring from the product photo and lets the AI paint only the rest", async () => {
    vi.stubEnv("FAL_KEY", "test");
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (u: string) => {
      calls.push(u);
      const json = u.includes("sam") ? { image: { url: await mask() } } : { images: [{ url: url(await flat(864, 1536, "#00ff00")) }] };
      return new Response(JSON.stringify(json), { status: 200 });
    });
    const out = await closeUpFromWornPhoto({ mime_type: "image/png", data: await photo() }, "a street");
    const { data, info } = await sharp(Buffer.from(out.split(",")[1], "base64")).raw().toBuffer({ resolveWithObject: true });
    const at = (x: number, y: number) => [...data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3)];
    expect([info.width, info.height]).toEqual([864, 1536]);
    const [r, g] = at(432, 768); // middle of the earring
    expect(r).toBeGreaterThan(240);
    expect(g).toBeLessThan(15);
    const [r2, g2] = at(60, 60); // background
    expect(g2).toBeGreaterThan(240);
    expect(r2).toBeLessThan(15);
    expect(calls.some((u) => u.includes("flux-pro"))).toBe(false); // refuses ear close-ups
  });

  it("throws when the AI refuses the photo, so the user hears about it", async () => {
    vi.stubEnv("FAL_KEY", "test");
    vi.stubGlobal("fetch", async (u: string) =>
      u.includes("sam") ? new Response(JSON.stringify({ image: { url: await mask() } }), { status: 200 }) : new Response(JSON.stringify({ detail: "flagged by a content checker" }), { status: 422 }),
    );
    await expect(closeUpFromWornPhoto({ mime_type: "image/png", data: await photo() }, "a street")).rejects.toThrow("flagged");
  });
});
