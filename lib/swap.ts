import sharp, { type OverlayOptions } from "sharp";

/**
 * Real-jewelry swap: image models redraw jewelry slightly differently in every still. After a still is made,
 * this finds the piece the model drew and covers it with a cutout of the REAL piece from the brand's product
 * photo, at the same place and size, with matched brightness and a soft edge.
 * If the drawn piece is at an angle or shape the flat product photo can't match, it does nothing and says so,
 * rather than pasting badly.
 *
 * Cost: two EVF-SAM masks on fal (fractions of a cent). Works for any single piece type.
 */

const SEGMENT_MODEL = process.env.FAL_SEGMENT_MODEL ?? "fal-ai/evf-sam";
const WORK = 320; // mask analysis size (long side)

async function segment(png: Buffer, prompt: string): Promise<Buffer> {
  const key = process.env.FAL_KEY;
  if (!key) throw new Error("FAL_KEY is not set");
  const res = await fetch(`https://fal.run/${SEGMENT_MODEL}`, {
    method: "POST",
    headers: { Authorization: `Key ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, image_url: `data:image/png;base64,${png.toString("base64")}`, mask_only: true, fill_holes: true }),
  });
  const json = (await res.json().catch(() => ({}))) as { image?: { url?: string }; detail?: unknown };
  if (!res.ok || !json.image?.url) throw new Error(`mask error ${res.status}`);
  const url = json.image.url;
  if (url.startsWith("data:")) return Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
  const r = await fetch(url);
  return Buffer.from(await r.arrayBuffer());
}

type Box = { x0: number; y0: number; x1: number; y1: number; area: number };

/** Connected white regions of a binary mask (4-neighbour), largest first. */
export function components(px: Uint8Array | Buffer, w: number, h: number, minArea: number): Box[] {
  const seen = new Uint8Array(w * h);
  const out: Box[] = [];
  const stack: number[] = [];
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || px[s] < 128) continue;
    const b: Box = { x0: w, y0: h, x1: -1, y1: -1, area: 0 };
    stack.push(s);
    seen[s] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w, y = (i / w) | 0;
      b.area++;
      if (x < b.x0) b.x0 = x;
      if (x > b.x1) b.x1 = x;
      if (y < b.y0) b.y0 = y;
      if (y > b.y1) b.y1 = y;
      for (const j of [i - 1, i + 1, i - w, i + w]) {
        if (j < 0 || j >= w * h || seen[j] || px[j] < 128) continue;
        if ((j === i - 1 && x === 0) || (j === i + 1 && x === w - 1)) continue;
        seen[j] = 1;
        stack.push(j);
      }
    }
    if (b.area >= minArea) out.push(b);
  }
  return out.sort((a, b) => b.area - a.area);
}

async function maskAt(mask: Buffer, w: number, h: number) {
  return sharp(mask).removeAlpha().resize(w, h, { fit: "fill" }).extractChannel(0).threshold(128).raw().toBuffer();
}

const meanLuma = (rgb: Buffer, alpha: Buffer) => {
  let s = 0, n = 0;
  for (let i = 0; i < alpha.length; i++) if (alpha[i] > 128) { s += 0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2]; n++; }
  return n ? s / n : 128;
};

export type SwapResult = { image: string; swapped: number; skipped: string; debug?: Record<string, unknown> };

/**
 * `still` is a data URL; `product` is the piece's clean product photo (jewelry on white).
 * Returns the still with the real piece pasted over each drawn one it could match.
 */
export async function swapRealPiece(still: string, product: { mime_type: string; data: string }, type: string, prompt?: string): Promise<SwapResult> {
  const stillBuf = Buffer.from(still.slice(still.indexOf(",") + 1), "base64");
  const stillImg = sharp(stillBuf).removeAlpha();
  const { width: SW = 0, height: SH = 0 } = await stillImg.metadata();
  const stillPng = await stillImg.png().toBuffer();
  const prodPng = await sharp(Buffer.from(product.data, "base64")).rotate().removeAlpha().png().toBuffer();
  const { width: PW = 0, height: PH = 0 } = await sharp(prodPng).metadata();
  if (!SW || !SH || !PW || !PH) return { image: still, swapped: 0, skipped: "Couldn't read the images." };

  const what = prompt ?? `the ${type}`;
  const [stillMaskRaw, prodMaskRaw] = await Promise.all([segment(stillPng, what), segment(prodPng, what)]);

  // The real piece: the largest region in the product photo (a photo of a pair gives one piece).
  const ps = Math.min(1, WORK / Math.max(PW, PH));
  const pw = Math.round(PW * ps), ph = Math.round(PH * ps);
  const prodSmall = await maskAt(prodMaskRaw, pw, ph);
  const real = components(prodSmall, pw, ph, pw * ph * 0.002)[0];
  if (!real) return { image: still, swapped: 0, skipped: `Couldn't find the ${type} in the product photo.` };
  const rx0 = Math.floor(real.x0 / ps), ry0 = Math.floor(real.y0 / ps);
  const rw = Math.min(PW - rx0, Math.ceil((real.x1 - real.x0 + 1) / ps));
  const rh = Math.min(PH - ry0, Math.ceil((real.y1 - real.y0 + 1) / ps));
  const realAspect = rw / rh;
  const prodMaskFull = await maskAt(prodMaskRaw, PW, PH);
  const cutRgb = await sharp(prodPng).removeAlpha().extract({ left: rx0, top: ry0, width: rw, height: rh }).raw().toBuffer();
  const cutA = await sharp(prodMaskFull, { raw: { width: PW, height: PH, channels: 1 } })
    .extract({ left: rx0, top: ry0, width: rw, height: rh }).extractChannel(0).raw().toBuffer();

  // The drawn pieces in the still.
  const ss = Math.min(1, WORK / Math.max(SW, SH));
  const sw = Math.round(SW * ss), sh = Math.round(SH * ss);
  const stillSmall = await maskAt(stillMaskRaw, sw, sh);
  const drawn = components(stillSmall, sw, sh, sw * sh * 0.0008).slice(0, 2);
  if (!drawn.length) return { image: still, swapped: 0, skipped: `Couldn't find the ${type} in this still.` };

  const stillRgb = await sharp(stillPng).removeAlpha().raw().toBuffer();
  const debug: Record<string, unknown> = {
    still: [SW, SH], product: [PW, PH], real: { x: rx0, y: ry0, w: rw, h: rh },
    drawn: drawn.map((d) => ({ x: Math.round(d.x0 / ss), y: Math.round(d.y0 / ss), w: Math.round((d.x1 - d.x0 + 1) / ss), h: Math.round((d.y1 - d.y0 + 1) / ss) })),
    stillMask: `data:image/png;base64,${(await sharp(stillMaskRaw).resize(200).png().toBuffer()).toString("base64")}`,
    productMask: `data:image/png;base64,${(await sharp(prodMaskRaw).resize(200).png().toBuffer()).toString("base64")}`,
  };
  const layers: OverlayOptions[] = [];
  const skipped: string[] = [];
  for (const d of drawn) {
    const bx0 = d.x0 / ss, by0 = d.y0 / ss;
    const bw = (d.x1 - d.x0 + 1) / ss, bh = (d.y1 - d.y0 + 1) / ss;
    const aspect = bw / bh;
    // Seen from a different angle (or partly hidden): a flat cutout would look pasted on.
    if (aspect / realAspect > 1.45 || realAspect / aspect > 1.45) {
      skipped.push(`one ${type} is turned or partly hidden, so it was left as drawn`);
      continue;
    }
    // Cover the drawn piece fully: scale the real one to the larger of the two fits, centred on it.
    const k = Math.max(bw / rw, bh / rh) * 1.04;
    const tw = Math.max(4, Math.round(rw * k)), th = Math.max(4, Math.round(rh * k));
    const left = Math.round(bx0 + bw / 2 - tw / 2), top = Math.round(by0 + bh / 2 - th / 2);
    if (left < 0 || top < 0 || left + tw > SW || top + th > SH) {
      skipped.push(`one ${type} is at the edge of the frame, so it was left as drawn`);
      continue;
    }
    // Match brightness to the drawn piece so the real one sits in the still's light.
    const region = await sharp(stillRgb, { raw: { width: SW, height: SH, channels: 3 } })
      .extract({ left, top, width: tw, height: th }).raw().toBuffer();
    const regionA = await sharp(await maskAt(stillMaskRaw, SW, SH), { raw: { width: SW, height: SH, channels: 1 } })
      .extract({ left, top, width: tw, height: th }).extractChannel(0).raw().toBuffer();
    const rgb = await sharp(cutRgb, { raw: { width: rw, height: rh, channels: 3 } }).resize(tw, th, { fit: "fill" }).raw().toBuffer();
    const a = await sharp(cutA, { raw: { width: rw, height: rh, channels: 1 } }).resize(tw, th, { fit: "fill" }).blur(1.2).extractChannel(0).raw().toBuffer();
    const gain = Math.max(0.6, Math.min(1.4, meanLuma(region, regionA) / Math.max(1, meanLuma(rgb, a))));
    // Only where the drawn piece shows (slightly widened): a hand or hair in front of it stays in front.
    const grow = Math.max(3, Math.round(Math.max(tw, th) * 0.06)) | 1;
    const near = await sharp(regionA, { raw: { width: tw, height: th, channels: 1 } })
      .blur(grow).threshold(8).blur(1.2).extractChannel(0).raw().toBuffer();
    for (let i = 0; i < a.length; i++) a[i] = Math.round((a[i] * near[i]) / 255);
    const rgba = Buffer.alloc(tw * th * 4);
    for (let i = 0; i < tw * th; i++) {
      for (let c = 0; c < 3; c++) rgba[i * 4 + c] = Math.min(255, Math.round(rgb[i * 3 + c] * gain));
      rgba[i * 4 + 3] = a[i];
    }
    layers.push({ input: await sharp(rgba, { raw: { width: tw, height: th, channels: 4 } }).png().toBuffer(), left, top });
  }
  if (!layers.length) return { image: still, swapped: 0, skipped: skipped.join("; "), debug };
  const out = await sharp(stillPng).composite(layers).jpeg({ quality: 92 }).toBuffer();
  return { image: `data:image/jpeg;base64,${out.toString("base64")}`, swapped: layers.length, skipped: skipped.join("; "), debug };
}
