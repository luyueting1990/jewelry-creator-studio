import sharp from "sharp";

/**
 * Close-ups that keep the brand's REAL earring: the earring (and the ear wearing it) is cut out of the brand's
 * own worn product photo and kept pixel for pixel; only the rest of the frame is redrawn (hair, skin, light,
 * background) by an inpainting model. Image models asked to "edit" a photo tend to redraw the whole thing,
 * which changes the earring; a mask makes that impossible.
 *
 * Cost on fal: one EVF-SAM mask (fractions of a cent) + one fill (about $0.05).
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

/** Bounding box of the white pixels of a single-channel mask, or null if (almost) empty. */
function bbox(px: Buffer, w: number, h: number) {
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
  return n < w * h * 0.002 ? null : { x0, y0, x1, y1 };
}

/**
 * Makes a 9:16 close-up from a worn product photo, keeping the earring exact.
 * `scene` describes everything that may change (model look, hair, light, background).
 * Throws when that isn't possible. The caller must tell the user: a drawn earring is never a silent replacement.
 */
export async function closeUpFromWornPhoto(photo: { mime_type: string; data: string }, scene: string): Promise<string> {
  const src = Buffer.from(photo.data, "base64");
  const img = sharp(src).rotate();
  const { width: W = 0, height: H = 0 } = await img.metadata();
  if (!W || !H) throw new Error("Couldn't read the product photo");
  const srcPng = await img.png().toBuffer();

  // 1. Find the earring and the ear wearing it.
  const seg = await falRun(SEGMENT_MODEL, {
    prompt: "the earring and the ear wearing it",
    image_url: dataUrl(srcPng, "image/png"),
    mask_only: true,
    fill_holes: true,
    expand_mask: 6,
  });
  const maskUrl = (seg.image as { url?: string } | undefined)?.url;
  if (!maskUrl) throw new Error("No earring mask returned");
  const keepFull = await sharp(await download(maskUrl)).resize(W, H, { fit: "fill" }).greyscale().raw().toBuffer();
  const box = bbox(keepFull, W, H);
  if (!box) throw new Error("Couldn't find the earring in the photo");

  // 2. A 9:16 window around the earring, as large as the photo allows, so it stays large and sharp.
  let cw = W, ch = Math.round((W * 16) / 9);
  if (ch > H) { ch = H; cw = Math.round((H * 9) / 16); }
  const cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2;
  const left = Math.max(0, Math.min(W - cw, Math.round(cx - cw / 2)));
  const top = Math.max(0, Math.min(H - ch, Math.round(cy - ch / 2)));
  const region = { left, top, width: cw, height: ch };

  const photoCrop = await sharp(srcPng).extract(region).resize(OUT_W, OUT_H, { fit: "fill" }).png().toBuffer();
  const keepCrop = await sharp(keepFull, { raw: { width: W, height: H, channels: 1 } })
    .extract(region).resize(OUT_W, OUT_H, { fit: "fill" }).png().toBuffer();
  // Inpainting fills the WHITE area, so the fill mask is the inverse of what we keep.
  const fillMask = await sharp(keepCrop).negate({ alpha: false }).png().toBuffer();

  // 3. Redraw everything except the earring and ear.
  const fill = await falRun(FILL_MODEL, {
    prompt: `Vertical close-up photo of a woman's ear wearing the earring, the earring large, sharp and in focus. ${scene} Photorealistic, natural skin texture, seamless and consistent lighting, no text.`.slice(0, 1800),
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

  // 4. Put the real earring back on top with a soft edge, so it is guaranteed untouched.
  const a = await sharp(keepCrop).greyscale().blur(2).raw().toBuffer();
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
