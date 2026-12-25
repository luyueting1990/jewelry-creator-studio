import sharp from "sharp";
import { sam3 } from "./tryon";

/**
 * Kive-style close-up: keep ONLY the real earring from the brand's worn photo (exact pixels) and redraw
 * everything else as a new model and scene (ear, skin, hair, background). About $0.07 on fal.
 */
const FILL = process.env.FAL_RESTYLE_MODEL ?? "fal-ai/flux-lora-fill";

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
const png = (b: Buffer) => `data:image/png;base64,${b.toString("base64")}`;

export async function newModelCloseUp(photo: { mime_type: string; data: string }, look: string): Promise<string> {
  const src = await sharp(Buffer.from(photo.data, "base64")).rotate().removeAlpha().png().toBuffer();
  const { width: W = 0, height: H = 0 } = await sharp(src).metadata();
  const ear = await sam3(src, "earring", W, H);
  let x0 = W, y0 = H, x1 = 0, y1 = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (ear[y * W + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }

  // Tight 9:16 frame: the earring fills about half the height, like a jewelry campaign close-up.
  let ch = Math.min(H, Math.round((y1 - y0 + 1) * 2.7)), cw = Math.round((ch * 9) / 16);
  if (cw > W) { cw = W; ch = Math.round((W * 16) / 9); }
  const left = Math.max(0, Math.min(W - cw, Math.round((x0 + x1) / 2 - cw / 2)));
  const top = Math.max(0, Math.min(H - ch, Math.round(y0 - ch * 0.28)));
  const OW = 864, OH = 1536;
  const region = { left, top, width: cw, height: ch };
  const photoCrop = await sharp(src).extract(region).resize(OW, OH, { fit: "fill" }).png().toBuffer();
  const keep = await sharp(ear, { raw: { width: W, height: H, channels: 1 } }).extract(region).resize(OW, OH, { fit: "fill" }).extractChannel(0).raw().toBuffer();
  const keepWide = await sharp(keep, { raw: { width: OW, height: OH, channels: 1 } }).blur(2).threshold(20).extractChannel(0).raw().toBuffer();
  const fillMask = Buffer.alloc(OW * OH);
  for (let i = 0; i < fillMask.length; i++) fillMask[i] = keepWide[i] ? 0 : 255;

  const out = await fal(FILL, {
    prompt: `Editorial jewelry campaign close-up photo of a woman's ear and jaw, the earring hanging from her pierced earlobe. The woman: ${look}. Photorealistic skin texture, soft directional light, shallow depth of field. No other jewelry, no text, no watermark.`.slice(0, 1800),
    image_url: png(photoCrop),
    mask_url: png(await sharp(fillMask, { raw: { width: OW, height: OH, channels: 1 } }).png().toBuffer()),
    output_format: "png",
    image_size: { width: OW, height: OH },
    num_inference_steps: 28,
    paste_back: true,
  });
  const url = (out.images as { url?: string }[] | undefined)?.[0]?.url;
  if (!url) throw new Error("No image returned");
  const drawn = url.startsWith("data:") ? Buffer.from(url.slice(url.indexOf(",") + 1), "base64") : Buffer.from(await (await fetch(url)).arrayBuffer());
  const drawnRgb = await sharp(drawn).removeAlpha().resize(OW, OH, { fit: "fill" }).raw().toBuffer();
  const realRgb = await sharp(photoCrop).removeAlpha().raw().toBuffer();
  const a = await sharp(keep, { raw: { width: OW, height: OH, channels: 1 } }).blur(1).extractChannel(0).raw().toBuffer();
  const px = Buffer.alloc(OW * OH * 3);
  for (let i = 0; i < OW * OH; i++) { const k = a[i] / 255; for (let c = 0; c < 3; c++) px[i * 3 + c] = Math.round(realRgb[i * 3 + c] * k + drawnRgb[i * 3 + c] * (1 - k)); }
  return `data:image/jpeg;base64,${(await sharp(px, { raw: { width: OW, height: OH, channels: 3 } }).jpeg({ quality: 92 }).toBuffer()).toString("base64")}`;
}
