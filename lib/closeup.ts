import sharp, { type Sharp } from "sharp";
import type { JewelryType } from "./brief";
import { dataUrlToPart, generateImage } from "./gemini";

/**
 * Close-ups that keep the brand's REAL piece (earring, ring, bracelet or necklace).
 *
 * 1. SAM 3 marks the piece in the brand's own worn photo.
 * 2. The picture AI paints a new model and place around it, in the same framing. It always redraws the piece a
 *    little, so its version is never shown:
 * 3. SAM 3 marks the redrawn piece too, the real one is laid exactly over it, and what still sticks out is covered.
 * When the two don't line up this throws, and the user is told: a drawn piece is never a silent replacement.
 *
 * Cost on fal: one picture (about $0.15) + two SAM 3 marks (half a cent each).
 */

const SEGMENT_MODEL = process.env.FAL_SEGMENT_MODEL_3 ?? "fal-ai/sam-3/image";
const OUT_W = 864;
const OUT_H = 1536; // 9:16
const N = OUT_W * OUT_H;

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

/** What stays where it is in the photo for each kind of jewelry. */
const WEARS: Record<JewelryType, { view: string; part: string }> = {
  earring: { view: "an ear wearing the earring", part: "ear" },
  ring: { view: "a hand wearing the ring", part: "hand and fingers" },
  bracelet: { view: "a wrist wearing the bracelet", part: "wrist and hand" },
  necklace: { view: "a neck wearing the necklace", part: "neck and collarbones" },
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
 * The 9:16 part of the photo to show: as large as the photo (or `tallest`) allows, around `kept`, and always with the
 * whole piece in it. A wide necklace or a long earring can need more than the photo has: then the window goes past its edge.
 */
export function frameAround(W: number, H: number, kept: Box, piece: Box, tallest = H) {
  let cw = W, ch = (W * 16) / 9;
  if (ch > H) { ch = H; cw = (H * 9) / 16; }
  if (ch > tallest) { cw *= tallest / ch; ch = tallest; }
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

/** Marks every part of the piece (a front-and-back earring is two parts) as a 0/255 picture; null when there is none. */
async function mark(image: Buffer, type: JewelryType, w: number, h: number): Promise<{ px: Buffer; box: Box } | null> {
  const out = await falRun(SEGMENT_MODEL, { image_url: dataUrl(image, "image/png"), prompt: type, apply_mask: false, return_multiple_masks: true, max_masks: 6, include_scores: true, sync_mode: true });
  const scores = Array.isArray(out.scores) ? (out.scores as number[]) : [];
  const found: { px: Buffer; box: Box; size: number }[] = [];
  for (const [i, m] of ((out.masks as { url?: string }[] | undefined) ?? []).entries()) {
    if (!m.url || (typeof scores[i] === "number" && scores[i] < 0.4)) continue;
    const px = await sharp(await download(m.url)).removeAlpha().resize(w, h, { fit: "fill" }).extractChannel(0).threshold(128).raw().toBuffer();
    const box = bbox(px, w, h, 0.0001);
    if (box) found.push({ px, box, size: (box.x1 - box.x0) * (box.y1 - box.y0) });
  }
  if (!found.length) return null;
  // The biggest one, and the parts right next to it. Jewelry on the other ear or hand is not this piece.
  found.sort((a, b) => b.size - a.size);
  const all = { ...found[0].box };
  const px = Buffer.from(found[0].px);
  for (const f of found.slice(1)) {
    const near = 0.35 * Math.max(all.x1 - all.x0, all.y1 - all.y0);
    if (f.box.x0 > all.x1 + near || f.box.x1 < all.x0 - near || f.box.y0 > all.y1 + near || f.box.y1 < all.y0 - near) continue;
    for (let i = 0; i < px.length; i++) if (f.px[i]) px[i] = 255;
    all.x0 = Math.min(all.x0, f.box.x0); all.y0 = Math.min(all.y0, f.box.y0);
    all.x1 = Math.max(all.x1, f.box.x1); all.y1 = Math.max(all.y1, f.box.y1);
  }
  return { px, box: all };
}

const gray = (px: Buffer) => sharp(px, { raw: { width: OUT_W, height: OUT_H, channels: 1 } });
/** Softens a mask; `grow` makes it bigger by about that many pixels first. */
async function soft(px: Buffer, grow: number, blur: number): Promise<Buffer> {
  const big = grow ? await gray(px).blur(grow).threshold(24).extractChannel(0).raw().toBuffer() : px;
  return blur ? gray(big).blur(blur).extractChannel(0).raw().toBuffer() : big;
}

type Fit = { scale: number; dx: number; dy: number };

/** How to scale and move the real piece (mask a) so it covers the redrawn one (mask b). Both are OUT_W × OUT_H. */
async function fitOver(a: Buffer, aBox: Box, b: Buffer, bBox: Box): Promise<Fit> {
  const q = 4, w = OUT_W / q, h = OUT_H / q;
  const small = async (px: Buffer) => gray(px).resize(w, h, { fit: "fill" }).blur(1).extractChannel(0).raw().toBuffer();
  const [A, B] = [await small(a), await small(b)];
  const pts: [number, number, number][] = [];
  let sumA = 0, sumB = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = A[y * w + x]; if (v > 8) { pts.push([x, y, v]); sumA += v; } sumB += B[y * w + x]; }
  const cx = (aBox.x0 + aBox.x1) / 2 / q, cy = (aBox.y0 + aBox.y1) / 2 / q;
  const tx = (bBox.x0 + bBox.x1) / 2 / q, ty = (bBox.y0 + bBox.y1) / 2 / q;
  const start = Math.sqrt(((bBox.x1 - bBox.x0 + 1) * (bBox.y1 - bBox.y0 + 1)) / ((aBox.x1 - aBox.x0 + 1) * (aBox.y1 - aBox.y0 + 1)));
  const score = (s: number, mx: number, my: number) => {
    let hit = 0;
    for (const [x, y, v] of pts) {
      const X = Math.round(mx + (x - cx) * s), Y = Math.round(my + (y - cy) * s);
      if (X >= 0 && Y >= 0 && X < w && Y < h) hit += Math.min(v, B[Y * w + X]);
    }
    hit *= s * s;
    return hit / (sumA * s * s + sumB - hit);
  };
  let best = { s: start, x: tx, y: ty, v: score(start, tx, ty) };
  for (const [ds, dm] of [[0.06, 4], [0.03, 2], [0.015, 1], [0.008, 0.5], [0.004, 0.25]]) {
    for (let moved = true, n = 0; moved && n < 12; n++) {
      moved = false;
      const from = best;
      for (const s of [-ds, 0, ds]) for (const x of [-dm, 0, dm]) for (const y of [-dm, 0, dm]) {
        const t = { s: from.s * (1 + s), x: from.x + x, y: from.y + y };
        const v = score(t.s, t.x, t.y);
        if (v > best.v + 1e-6) { best = { ...t, v }; moved = true; }
      }
    }
  }
  return { scale: best.s, dx: (best.x - cx * best.s) * q, dy: (best.y - cy * best.s) * q };
}

/** Applies a fit to a picture of OUT_W × OUT_H, returning raw pixels of the same size (empty parts are black). */
async function moveBy(image: Buffer, channels: 1 | 3, f: Fit): Promise<Buffer> {
  const src = await sharp(image, { raw: { width: OUT_W, height: OUT_H, channels } });
  return src
    .affine([f.scale, 0, 0, f.scale], { background: "black", odx: 0, ody: 0, interpolator: "bicubic" })
    .toColourspace(channels === 1 ? "b-w" : "srgb")
    .raw()
    .toBuffer({ resolveWithObject: true })
    .then(({ data, info }) => {
      const out = Buffer.alloc(N * channels);
      const ox = Math.round(f.dx), oy = Math.round(f.dy), c = info.channels;
      for (let y = Math.max(0, oy); y < Math.min(OUT_H, oy + info.height); y++)
        for (let x = Math.max(0, ox); x < Math.min(OUT_W, ox + info.width); x++)
          for (let k = 0; k < channels; k++) out[(y * OUT_W + x) * channels + k] = data[((y - oy) * info.width + (x - ox)) * c + Math.min(k, c - 1)];
      return out;
    });
}

/** A 0/255 mask from a cut-out picture of OUT_W × OUT_H. */
const binary = (png: Buffer) => sharp(png).greyscale().threshold(128).extractChannel(0).raw().toBuffer();

/** An earring hangs under the ear, so the window leaves room above it. */
const aroundOf = (type: JewelryType, b: Box, h: number): Box =>
  type === "earring" ? { ...b, y0: Math.max(0, b.y0 - Math.max((b.y1 - b.y0) * 0.9, h * 0.1)) } : b;

/**
 * Lays the real piece from the photo over the one the AI drew, and covers what sticks out of it.
 * Everything is OUT_W × OUT_H; returns raw RGB pixels. Throws when the two are not the same piece in the same pose.
 */
export async function layOver(photoPng: Buffer, realMask: Buffer, scenePng: Buffer, drawn: Buffer, type: JewelryType): Promise<Buffer> {
  const realBox = bbox(realMask, OUT_W, OUT_H, 0.0001), drawnBox = bbox(drawn, OUT_W, OUT_H, 0.0001);
  if (!realBox || !drawnBox) throw new Error(`Couldn't find the ${type}`);
  const fit = await fitOver(realMask, realBox, drawn, drawnBox);
  if (fit.scale < 0.2 || fit.scale > 2.5) throw new Error(`The new picture shows the ${type} at another size (${fit.scale.toFixed(2)})`);
  const mask = await moveBy(realMask, 1, fit);
  const photoPx = await moveBy(await sharp(photoPng).removeAlpha().raw().toBuffer(), 3, fit);
  const near = await soft(mask, 6, 0);
  let over = 0, size = 0;
  for (let i = 0; i < N; i++) if (drawn[i] > 127) { size++; if (!near[i]) over++; }
  if (over > size * 0.15) throw new Error(`The real ${type} doesn't line up with the new picture (${Math.round((over / size) * 100)}% sticks out)`);

  // What sticks out of the redrawn piece is painted over with what is right next to it (skin, hair, street), from the
  // outside in, so no edge of the AI's version is left around the real one.
  const out = await sharp(scenePng).removeAlpha().raw().toBuffer();
  const gone = await soft(drawn, 5, 0);
  let edge: number[] = [];
  const known = Buffer.alloc(N, 1);
  for (let i = 0; i < N; i++) if (gone[i]) known[i] = 0;
  const around = [-1, 1, -OUT_W, OUT_W, -OUT_W - 1, -OUT_W + 1, OUT_W - 1, OUT_W + 1];
  const open = (i: number) => i > OUT_W && i < N - OUT_W && !known[i];
  for (let i = 0; i < N; i++) if (open(i) && around.some((o) => known[i + o])) edge.push(i);
  while (edge.length) {
    const colors = edge.map((i) => {
      const sum = [0, 0, 0];
      let n = 0;
      for (const o of around) if (known[i + o]) { n++; for (let c = 0; c < 3; c++) sum[c] += out[(i + o) * 3 + c]; }
      return sum.map((v) => v / n);
    });
    edge.forEach((i, j) => { for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.round(colors[j][c]); known[i] = 1; });
    edge = [...new Set(edge.flatMap((i) => around.map((o) => i + o).filter(open)))];
  }
  const keep = await soft(mask, 0, 1);
  for (let i = 0; i < N; i++) {
    const k = keep[i] / 255;
    if (k) for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.round(photoPx[i * 3 + c] * k + out[i * 3 + c] * (1 - k));
  }
  return out;
}

/**
 * Makes a 9:16 close-up from a worn product photo, keeping the piece exact.
 * `scene` describes everything that may change (model look, hair, clothes, place, light).
 */
export async function closeUpFromWornPhoto(photo: { mime_type: string; data: string }, scene: string, type: JewelryType = "earring"): Promise<string> {
  const src = await sharp(Buffer.from(photo.data, "base64")).rotate().removeAlpha().png().toBuffer();
  const { width: W = 0, height: H = 0 } = await sharp(src).metadata();
  if (!W || !H) throw new Error("Couldn't read the product photo");

  // 1. The real piece, and a 9:16 window around it that makes it large.
  const real = await mark(src, type, W, H);
  if (!real) throw new Error(`Couldn't find the ${type} in the photo`);
  const b = real.box, pw = b.x1 - b.x0 + 1, ph = b.y1 - b.y0 + 1;
  if (pw * ph > W * H * 0.7) throw new Error(`Couldn't tell the ${type} apart from the rest of the photo`);
  const region = frameAround(W, H, aroundOf(type, b, H), b, Math.max(H * 0.45, ph * 3.2, pw * 3.2));
  const crop = await cut(sharp(src), W, H, region, "copy");
  const realMask = await binary(await cut(sharp(real.px, { raw: { width: W, height: H, channels: 1 } }), W, H, region, "background"));
  const stretched = region.top < 0 || region.left < 0;

  // 2. A new model and place around it.
  const { view, part } = WEARS[type];
  const painted = await generateImage(
    [
      { text: "THE PHOTO TO EDIT:" },
      dataUrlToPart(dataUrl(crop, "image/png")),
      { text: `Edit this real product photo of ${view}.
KEEP exactly where they are, at the same size: the ${type}, the ${part} wearing it, the pose, which way the person faces (never mirror the photo), the camera angle, the crop and the distance. Don't zoom out, move, turn or reframe anything, even if the description below sounds wider. Keep the soft light on the ${type} and the skin next to it as it is now.
CHANGE everything around it: the person becomes the model described below (hair, skin tone, clothes and any part of the face that shows), and the background becomes the place described below, softly out of focus. None of the old hair, clothes or background stays.${stretched ? " The stretched bands at the edges are empty space: continue the picture there." : ""}
${scene.slice(0, 1600)}
One ${type} only, no other jewelry. A real, photorealistic photo with natural skin texture. No text, no logos.` },
    ],
    "9:16",
    "2K", // same price as 1K, and sharp enough to crop
  );
  const paintedPng = await sharp(await download(painted)).removeAlpha().png().toBuffer();

  // 3. Where the AI put its own version. The picture is cropped around it when it zoomed out, so this stays a close-up.
  const { width: PW = 0, height: PH = 0 } = await sharp(paintedPng).metadata();
  const found = await mark(paintedPng, type, PW, PH);
  if (!found) throw new Error(`The new picture has no ${type} to replace`);
  const d = found.box, dh = d.y1 - d.y0 + 1, dw = d.x1 - d.x0 + 1;
  const show = frameAround(PW, PH, aroundOf(type, d, PH), d, Math.max(PH * 0.5, dh * 3.6, dw * 3.2));
  const scenePng = await cut(sharp(paintedPng), PW, PH, show, "copy");
  const drawn = await binary(await cut(sharp(found.px, { raw: { width: PW, height: PH, channels: 1 } }), PW, PH, show, "background"));

  // 4. The real piece goes exactly over it.
  const out = await layOver(crop, realMask, scenePng, drawn, type);
  return dataUrl(await sharp(out, { raw: { width: OUT_W, height: OUT_H, channels: 3 } }).jpeg({ quality: 93 }).toBuffer(), "image/jpeg");
}
