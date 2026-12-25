import sharp from "sharp";
import { falImage } from "./fal";
import { generateJson, type Part } from "./gemini";

/**
 * Real-earring try-on on a NEW model (test):
 * 1. Nano Banana Pro makes a new model from the brand's worn photo: same framing and ear, different person, bare ears.
 * 2. SAM 3 cuts the REAL earring out of the brand's photo (exact pixels).
 * 3. Gemini finds the ear in both pictures, so the earring is moved and scaled with the ear.
 * 4. The real earring is placed on the new model; Flux Fill redraws only a thin band of skin around it
 *    (contact shadow, light), then the real earring goes back on top, so it is never redrawn.
 */

const SAM3 = process.env.FAL_SEGMENT_MODEL_3 ?? "fal-ai/sam-3/image";
const FILL = process.env.FAL_FILL_MODEL ?? "fal-ai/flux-pro/v1/fill";

async function fal(model: string, body: unknown): Promise<Record<string, unknown>> {
  const key = process.env.FAL_KEY;
  if (!key) throw new Error("FAL_KEY is not set");
  const res = await fetch(`https://fal.run/${model}`, {
    method: "POST",
    headers: { Authorization: `Key ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(`fal ${model} ${res.status}: ${JSON.stringify(json.detail ?? json).slice(0, 200)}`);
  return json;
}

async function bytes(url: string): Promise<Buffer> {
  if (url.startsWith("data:")) return Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
  return Buffer.from(await (await fetch(url)).arrayBuffer());
}
const png = (b: Buffer) => `data:image/png;base64,${b.toString("base64")}`;
const toPart = (b: Buffer, mime = "image/jpeg"): Part => ({ inline_data: { mime_type: mime, data: b.toString("base64") } });

/** Single-channel 0/255 mask of the largest object SAM 3 finds for `prompt`, at w×h. */
export async function sam3(image: Buffer, prompt: string, w: number, h: number): Promise<Buffer> {
  const out = await fal(SAM3, { image_url: png(image), prompt, apply_mask: false, return_multiple_masks: true, max_masks: 3, include_scores: true, sync_mode: true });
  const masks = (out.masks as { url: string }[] | undefined) ?? [];
  let best: Buffer | null = null, bestArea = 0;
  for (const m of masks) {
    const px = await sharp(await bytes(m.url)).removeAlpha().resize(w, h, { fit: "fill" }).extractChannel(0).threshold(128).raw().toBuffer();
    let a = 0;
    for (let i = 0; i < px.length; i++) if (px[i]) a++;
    if (a > bestArea) { best = px; bestArea = a; }
  }
  if (!best || bestArea < w * h * 0.0005) throw new Error(`Couldn't find "${prompt}"`);
  return best;
}

function bbox(px: Buffer, w: number, h: number) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[y * w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return { x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

export async function tryOnNewModel(shop: { mime_type: string; data: string }, modelText: string, reuseModel?: string) {
  const shopBuf = await sharp(Buffer.from(shop.data, "base64")).rotate().removeAlpha().jpeg({ quality: 95 }).toBuffer();
  const { width: W = 0, height: H = 0 } = await sharp(shopBuf).metadata();
  const ratio = W / H < 0.6 ? "9:16" : W / H < 0.72 ? "2:3" : W / H < 0.9 ? "3:4" : "1:1";

  // 1. New model, same framing, bare ears.
  const modelUrl = reuseModel ?? await falImage(
    `Replace the person in this photo with a different woman: ${modelText}. Keep exactly the same camera angle, crop, head position, and the ear in the same place and size. Remove ALL jewelry: her ears are completely bare, no earrings, no studs, no piercing jewelry. Photorealistic skin texture, natural light. No text.`,
    [`data:image/jpeg;base64,${shopBuf.toString("base64")}`],
    ratio,
  );
  const modelBuf = await sharp(await bytes(modelUrl)).removeAlpha().resize(W, H, { fit: "cover" }).jpeg({ quality: 95 }).toBuffer();

  // 2. The real earring, cut out of the brand's photo.
  const ear = await sam3(shopBuf, "earring", W, H);
  const eb = bbox(ear, W, H);
  let earArea = 0;
  for (let i = 0; i < ear.length; i++) if (ear[i]) earArea++;
  if (earArea > W * H * 0.08) throw new Error("The earring mask is too big (it may have taken the ear)");
  const shopRgb = await sharp(shopBuf).raw().toBuffer();

  // 3. Where the ear is in both pictures (normalised 0–1000 boxes).
  const raw = (await generateJson([
    toPart(shopBuf), toPart(modelBuf),
    { text: 'Image 1 and image 2 each show a person\'s ear. Return JSON {"shop":[ymin,xmin,ymax,xmax],"model":[ymin,xmin,ymax,xmax]} with the bounding box of the visible ear (outer ear incl. earlobe) in image 1 (shop) and image 2 (model), each value 0-1000 of the image height/width.' },
  ], { temperature: 0 }).catch(() => null)) as unknown;
  // Gemini answers either {shop:[…],model:[…]} or [{box_2d:[…],label:"shop"},{box_2d:[…],label:"model"}].
  const boxes: { shop?: number[]; model?: number[] } = {};
  if (Array.isArray(raw)) {
    raw.forEach((b: { box_2d?: number[]; label?: string }, i: number) => {
      const k = /model|2/.test(String(b.label ?? "")) ? "model" : /shop|1/.test(String(b.label ?? "")) ? "shop" : i === 0 ? "shop" : "model";
      if (Array.isArray(b.box_2d)) boxes[k] = b.box_2d;
    });
  } else if (raw && typeof raw === "object") {
    const r = raw as Record<string, unknown>;
    for (const k of ["shop", "model"] as const) {
      const v = r[k] as number[] | { box_2d?: number[] } | undefined;
      boxes[k] = Array.isArray(v) ? v : v?.box_2d;
    }
  }
  let s = 1, dx = 0, dy = 0;
  if (boxes.shop?.length === 4 && boxes.model?.length === 4) {
    const [sy0, sx0, sy1] = boxes.shop.map((v, i) => (v / 1000) * (i % 2 ? W : H));
    const [my0, mx0, my1] = boxes.model.map((v, i) => (v / 1000) * (i % 2 ? W : H));
    s = Math.max(0.5, Math.min(2, (my1 - my0) / Math.max(1, sy1 - sy0)));
    dx = mx0 - sx0 * s;
    dy = my0 - sy0 * s;
  }

  // 4. Place it: earring RGBA crop, scaled and moved with the ear.
  const pad = 6;
  const cx0 = Math.max(0, eb.x0 - pad), cy0 = Math.max(0, eb.y0 - pad);
  const cw = Math.min(W - cx0, eb.w + 2 * pad), ch = Math.min(H - cy0, eb.h + 2 * pad);
  const rgba = Buffer.alloc(cw * ch * 4);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    const si = (cy0 + y) * W + (cx0 + x), di = y * cw + x;
    rgba[di * 4] = shopRgb[si * 3]; rgba[di * 4 + 1] = shopRgb[si * 3 + 1]; rgba[di * 4 + 2] = shopRgb[si * 3 + 2]; rgba[di * 4 + 3] = ear[si];
  }
  const tw = Math.max(4, Math.round(cw * s)), th = Math.max(4, Math.round(ch * s));
  const left = Math.round(cx0 * s + dx), top = Math.round(cy0 * s + dy);
  const piece = await sharp(rgba, { raw: { width: cw, height: ch, channels: 4 } }).resize(tw, th).blur(0.4).png().toBuffer();
  const placed = await sharp(modelBuf).composite([{ input: piece, left: Math.max(0, left), top: Math.max(0, top) }]).png().toBuffer();

  // 5. Blend: redraw only a thin band of skin around the earring, then put the real earring back on top.
  const pieceMask = await sharp({ create: { width: W, height: H, channels: 3, background: "black" } })
    .composite([{ input: await sharp(piece).extractChannel(3).toColourspace("b-w").png().toBuffer(), left: Math.max(0, left), top: Math.max(0, top) }])
    .extractChannel(0).raw().toBuffer();
  const grown = await sharp(pieceMask, { raw: { width: W, height: H, channels: 1 } }).blur(Math.max(2, Math.round(W * 0.006))).threshold(10).extractChannel(0).raw().toBuffer();
  const band = Buffer.alloc(W * H);
  for (let i = 0; i < W * H; i++) band[i] = grown[i] && pieceMask[i] < 128 ? 255 : 0;
  const fill = await fal(FILL, {
    // Describe ONLY skin here: naming jewelry makes the fill draw extra jewelry parts in the band.
    prompt: `Smooth natural bare skin of the earlobe, cheek and neck, with a very soft contact shadow, matching the surrounding skin tone, texture and lighting exactly. Photorealistic skin only. No jewelry, no metal, no beads, no rings, no loops, no text.`,
    image_url: png(placed),
    mask_url: png(await sharp(band, { raw: { width: W, height: H, channels: 1 } }).png().toBuffer()),
    output_format: "png",
    safety_tolerance: "2",
  });
  const filledUrl = (fill.images as { url?: string }[] | undefined)?.[0]?.url;
  const blended = filledUrl ? await sharp(await bytes(filledUrl)).removeAlpha().resize(W, H, { fit: "fill" }).png().toBuffer() : placed;
  const out = await sharp(blended).composite([{ input: piece, left: Math.max(0, left), top: Math.max(0, top) }]).jpeg({ quality: 92 }).toBuffer();

  return {
    image: `data:image/jpeg;base64,${out.toString("base64")}`,
    model: `data:image/jpeg;base64,${modelBuf.toString("base64")}`,
    debug: { size: [W, H], earring: eb, scale: +s.toFixed(2), boxes },
  };
}
