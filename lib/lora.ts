import { fal } from "@fal-ai/client";
import { zipSync } from "fflate";

/**
 * Custom product model (Kive-style "Product Shots"): train a small LoRA on the brand's product photos once
 * (fal flux-lora-fast-training, about $2), then draw the product in any pose (fal flux-lora, a few cents a shot).
 */
const TRAINER = "fal-ai/flux-lora-fast-training";
const GENERATOR = "fal-ai/flux-lora";
export const TRIGGER = "RSBDEAR";

function client() {
  const key = process.env.FAL_KEY;
  if (!key) throw new Error("FAL_KEY is not set");
  fal.config({ credentials: key });
  return fal;
}

async function bytes(url: string): Promise<Uint8Array> {
  if (url.startsWith("data:")) return new Uint8Array(Buffer.from(url.slice(url.indexOf(",") + 1), "base64"));
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Couldn't download a photo (${r.status})`);
  return new Uint8Array(await r.arrayBuffer());
}

/** Zips the photos, uploads them to fal and starts training. Returns the job id. */
export async function startProductTraining(photos: string[]): Promise<string> {
  const f = client();
  const files: Record<string, Uint8Array> = {};
  for (const [i, p] of photos.entries()) files[`photo_${i + 1}.jpg`] = await bytes(p);
  const zip = zipSync(files, { level: 0 });
  const zipUrl = await f.storage.upload(new Blob([zip as BlobPart], { type: "application/zip" }));
  const job = await f.queue.submit(TRAINER, {
    input: { images_data_url: zipUrl, trigger_word: TRIGGER, is_style: false, create_masks: true, steps: 1000 },
  });
  return job.request_id;
}

export async function trainingStatus(id: string): Promise<{ status: string; lora?: string }> {
  const f = client();
  const s = await f.queue.status(TRAINER, { requestId: id, logs: false });
  if (s.status !== "COMPLETED") return { status: s.status };
  const r = await f.queue.result(TRAINER, { requestId: id });
  const lora = (r.data as { diffusers_lora_file?: { url?: string } }).diffusers_lora_file?.url;
  return { status: "COMPLETED", lora };
}

export async function shotWithProduct(lora: string, prompt: string): Promise<string> {
  const f = client();
  const r = await f.subscribe(GENERATOR, {
    input: { prompt, loras: [{ path: lora, scale: 1 }], image_size: "portrait_16_9", num_images: 1, output_format: "jpeg", num_inference_steps: 28, guidance_scale: 3.5 },
  });
  const url = (r.data as { images?: { url?: string }[] }).images?.[0]?.url;
  if (!url) throw new Error("No image returned");
  return url;
}
