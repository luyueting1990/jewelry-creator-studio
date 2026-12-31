import sharp, { type Sharp } from "sharp";
import type { JewelryType } from "./brief";

/**
 * Close-ups that keep the brand's REAL piece (earring, ring, bracelet or necklace): the piece, and the part of the
 * body wearing it, is cut out of the brand's own worn product photo and kept pixel for pixel; only the rest of the
 * frame is redrawn (hair, clothes, light, background) by an inpainting model. Image models asked to "edit" a photo
 * tend to redraw the whole thing, which changes the piece; a mask makes that impossible.
 *
 * Cost on fal: two EVF-SAM masks (fractions of a cent each) + one fill (about $0.05).
 */

const SEGMENT_MODEL = process.env.FAL_SEGMENT_MODEL ?? "fal-ai/evf-sam";
// Flux Pro Fill refuses many ear close-ups because they are mostly skin; this one accepts normal product photos.
const FILL_MODEL = process.env.FAL_CLOSEUP_FILL_MODEL ?? "fal-ai/flux-lora-fill";
const OUT_W = 864;
const OUT_H = 1536; // 9:16

async function falRun(model: string, body: unknown): Promise<Record<string, unknown>> {
  const key = process.env.FAL_KEY;
  if (!key) throw new Error("FAL_KEY is not set");
  const res = await fetch(`https://fal.run/${model}`, {
    method: "POST",
    headers: { Authorization: `Key ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(`fal ${model} error ${res.status}: ${JSON.stringify(json.detail ?? json.error ?? "").slice(0, 200)}`);
  return json;
}

async function download(url: string): Promise<Buffer> {
  if (url.startsWith("data:")) return Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
  const r = await fetch(url);
  if (!r.ok) throw new Error(`download failed ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

const dataUrl = (buf: Buffer, type: string) => `data:${type};base64,${buf.toString("base64")}`;

/** What is kept from the photo for each kind of jewelry, and what the close-up shows. */
const KEEP: Record<JewelryType, { piece: string; worn: string; view: string }> = {
  earring: { piece: "the earring", worn: "the earring and the ear wearing it", view: "a person's ear wearing the earring" },
  ring: { piece: "the ring", worn: "the ring and the hand wearing it", view: "a person's hand wearing the ring" },
  bracelet: { piece: "the bracelet", worn: "the bracelet and the wrist and hand wearing it", view: "a person's wrist and hand wearing the bracelet" },
  necklace: { piece: "the necklace", worn: "the necklace and the neck wearing it", view: "a person's neck and collarbones wearing the necklace" },
};

type Box = { x0: number; y0: number; x1: number; y1: number };

/** Bounding box of the white pixels of a single-channel mask, or null if (almost) empty. */
function bbox(px: Buffer, w: number, h: number, least = 0.002): Box | null {
  let x0 = w, y0 = h, x1 = -1, y1 = -1, n = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (px[y * w + x] > 127) {
        n++;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  return n < w * h * least ? null : { x0, y0, x1, y1 };
}

/**
 * The 9:16 part of the photo to show: as large as the photo allows, around what is kept, and always with the whole
 * piece in it. A wide necklace or a long earring can need more than the photo has: then the window goes past its edge.
 */
export function frameAround(W: number, H: number, kept: Box, piece: Box) {
  let cw = W, ch = (W * 16) / 9;
  if (ch > H) { ch = H; cw = (H * 9) / 16; }
  const mx = (piece.x1 - piece.x0 + 1) * 0.08, my = (piece.y1 - piece.y0 + 1) * 0.05;
  const x0 = Math.max(0, piece.x0 - mx), x1 = Math.min(W, piece.x1 + 1 + mx);
  const y0 = Math.max(0, piece.y0 - my), y1 = Math.min(H, piece.y1 + 1 + my);
  const grow = Math.max(1, (x1 - x0) / cw, (y1 - y0) / ch);
  cw *= grow;
  ch *= grow;
  const place = (size: number, full: number, middle: number, a: number, b: number) => {
    if (size > full) return (full - size) / 2;
    const inside = Math.max(b - size, Math.min(a, middle - size / 2)); // the whole piece stays in
    return Math.max(0, Math.min(full - size, inside));
  };
  return {
    left: Math.round(place(cw, W, (kept.x0 + kept.x1) / 2, x0, x1)),
    top: Math.round(place(ch, H, (kept.y0 + kept.y1) / 2, y0, y1)),
    width: Math.round(cw),
    height: Math.round(ch),
  };
}

/** Cuts the window out; where it goes past the photo's edge, the edge is stretched (the AI paints that part). */
async function cut(image: Sharp, W: number, H: number, r: { left: number; top: number; width: number; height: number }, edge: "copy" | "background") {
  const left = Math.max(0, r.left), top = Math.max(0, r.top);
  const width = Math.min(W, r.left + r.width) - left, height = Math.min(H, r.top + r.height) - top;
  const inside = await image.extract({ left, top, width, height }).png().toBuffer();
  const pad = { left: left - r.left, top: top - r.top, right: r.width - width - (left - r.left), bottom: r.height - height - (top - r.top) };
  const whole = await sharp(inside).extend({ ...pad, extendWith: edge, background: "black" }).png().toBuffer();
  return sharp(whole).resize(OUT_W, OUT_H, { fit: "fill" }).png().toBuffer();
}

/**
 * Makes a 9:16 close-up from a worn product photo, keeping the piece exact.
 * `scene` describes everything that may change (model look, hair, light, background).
 * Throws when that isn't possible. The caller must tell the user: a drawn piece is never a silent replacement.
 */
export async function closeUpFromWornPhoto(photo: { mime_type: string; data: string }, scene: string, type: JewelryType = "earring"): Promise<string> {
  const src = Buffer.from(photo.data, "base64");
  const srcPng = await sharp(src).rotate().removeAlpha().png().toBuffer();
  const { width: W = 0, height: H = 0 } = await sharp(srcPng).metadata();
  if (!W || !H) throw new Error("Couldn't read the product photo");
  const { piece, worn, view } = KEEP[type];

  // 1. Find the piece, and the piece with the part of the body wearing it. Both together are kept, so no part of the
  // piece is lost when the second mask misses one (a stem hanging under the ear, the end of a chain).
  const find = async (prompt: string) => {
    const seg = await falRun(SEGMENT_MODEL, { prompt, image_url: dataUrl(srcPng, "image/png"), mask_only: true, fill_holes: true, expand_mask: 6 });
    const url = (seg.image as { url?: string } | undefined)?.url;
    if (!url) throw new Error("No mask returned");
    return sharp(await download(url)).resize(W, H, { fit: "fill" }).removeAlpha().greyscale().raw().toBuffer();
  };
  const [pieceMask, wornMask] = await Promise.all([find(piece), find(worn)]);
  const pieceBox = bbox(pieceMask, W, H, 0.0002);
  if (!pieceBox) throw new Error(`Couldn't find ${piece} in the photo`);
  const keep = Buffer.alloc(W * H);
  for (let i = 0; i < keep.length; i++) keep[i] = Math.max(pieceMask[i], wornMask[i]);
  const keptBox = bbox(keep, W, H, 0.0002) ?? pieceBox;

  // 2. A 9:16 window around it, as large as the photo allows, so it stays large and sharp.
  const region = frameAround(W, H, keptBox, pieceBox);
  const photoCrop = await cut(sharp(srcPng), W, H, region, "copy");
  const keepCrop = await cut(sharp(keep, { raw: { width: W, height: H, channels: 1 } }), W, H, region, "background");
  // Inpainting fills the WHITE area, so the fill mask is the inverse of what we keep.
  const fillMask = await sharp(keepCrop).negate({ alpha: false }).png().toBuffer();

  // 3. Redraw everything else.
  const fill = await falRun(FILL_MODEL, {
    prompt: `Vertical close-up photo of ${view}, ${piece} large, sharp and in focus. ${scene} Photorealistic, natural skin texture, seamless and consistent lighting, no other jewelry, no text.`.slice(0, 1800),
    image_url: dataUrl(photoCrop, "image/png"),
    mask_url: dataUrl(fillMask, "image/png"),
    output_format: "png",
    image_size: { width: OUT_W, height: OUT_H },
    num_inference_steps: 28,
    paste_back: true,
  });
  const outUrl = (fill.images as { url?: string }[] | undefined)?.[0]?.url;
  if (!outUrl) throw new Error("No close-up returned");
  const filled = await sharp(await download(outUrl)).resize(OUT_W, OUT_H, { fit: "fill" }).png().toBuffer();

  // 4. Put the real piece back on top with a soft edge, so it is guaranteed untouched.
  const a = await sharp(keepCrop).greyscale().blur(2).extractChannel(0).raw().toBuffer();
  const real = await sharp(photoCrop).removeAlpha().raw().toBuffer();
  const drawn = await sharp(filled).removeAlpha().raw().toBuffer();
  const px = Buffer.alloc(OUT_W * OUT_H * 3);
  for (let i = 0; i < OUT_W * OUT_H; i++) {
    const k = a[i] / 255;
    for (let c = 0; c < 3; c++) px[i * 3 + c] = Math.round(real[i * 3 + c] * k + drawn[i * 3 + c] * (1 - k));
  }
  const out = await sharp(px, { raw: { width: OUT_W, height: OUT_H, channels: 3 } }).jpeg({ quality: 92 }).toBuffer();
  return dataUrl(out, "image/jpeg");
}
