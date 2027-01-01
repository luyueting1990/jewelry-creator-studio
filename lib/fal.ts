/**
 * Minimal fal.ai queue client for image-to-video. Server only: the key never reaches the browser.
 * Video takes 1–2 minutes, so we submit a job and the browser polls its status.
 */

const QUEUE = "https://queue.fal.run";
export const VIDEO_MODEL =
  process.env.FAL_VIDEO_MODEL ??
  "fal-ai/kling-video/v2.5-turbo/pro/image-to-video";

export function hasFalKey(): boolean {
  return Boolean(process.env.FAL_KEY);
}

async function fal(path: string, init?: RequestInit) {
  const key = process.env.FAL_KEY;
  if (!key) throw new Error("FAL_KEY is not set");
  const res = await fetch(`${QUEUE}/${path}`, {
    ...init,
    headers: {
      Authorization: `Key ${key}`,
      "Content-Type": "application/json",
      ...init?.headers,
    },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const d = json.detail ?? json.error;
    // Validation errors come as a list of { loc, msg }: make them readable.
    const msg = Array.isArray(d)
      ? d
          .map(
            (x: { loc?: unknown[]; msg?: string }) =>
              `${(x.loc ?? []).slice(1).join(".")}: ${x.msg ?? ""}`,
          )
          .join("; ")
      : typeof d === "string"
        ? d
        : d
          ? JSON.stringify(d)
          : `fal.ai error ${res.status}`;
    console.error("fal error", res.status, msg);
    throw new Error(msg);
  }
  return json;
}

/** Starts a clip from one shot (Kling makes 5 or 10 s; 8 s is trimmed at export). Returns the job id. */
export async function submitVideo(
  imageUrl: string,
  prompt: string,
  seconds = 5,
  negative?: string,
  tailImageUrl?: string,
): Promise<string> {
  const json = await fal(VIDEO_MODEL, {
    method: "POST",
    body: JSON.stringify({
      prompt,
      image_url: imageUrl,
      duration: seconds > 5 ? "10" : "5",
      ...(negative ? { negative_prompt: negative, cfg_scale: 0.6 } : {}),
      ...(tailImageUrl ? { tail_image_url: tailImageUrl } : {}),
    }),
  });
  return json.request_id as string;
}

export type VideoStatus =
  | { status: "processing" }
  | { status: "done"; url: string }
  | { status: "failed"; error: string };

/** Wan 2.6 image-to-video (Alibaba), for comparing with Kling. 720p 5 s ≈ $0.50. Returns "wan-<id>". */
export const WAN_MODEL = process.env.FAL_WAN_MODEL ?? "wan/v2.6/image-to-video";

export async function submitWanClip(imageUrl: string, prompt: string, negative?: string): Promise<string> {
  const json = await fal(WAN_MODEL, {
    method: "POST",
    body: JSON.stringify({
      prompt: prompt.slice(0, 1500),
      image_url: imageUrl,
      resolution: "720p",
      duration: "5",
      enable_prompt_expansion: false,
      ...(negative ? { negative_prompt: negative.slice(0, 500) } : {}),
    }),
  });
  return `wan-${json.request_id as string}`;
}

/** HappyWan (Alibaba): a whole Reel with its cuts filmed in one go from reference pictures. Billed per second (720p list price $0.10). */
export const FILM_MODEL = process.env.FAL_FILM_MODEL ?? "alibaba/happy-wan/reference-to-video";
const FILM_RESOLUTION = process.env.FAL_FILM_RESOLUTION ?? "720p";

/** Films a whole Reel from its approved pictures (first) and the product photos (after them). Returns "film-<id>". */
export async function submitFilm(prompt: string, images: string[], seconds: number): Promise<string> {
  const json = await fal(FILM_MODEL, {
    method: "POST",
    body: JSON.stringify({ prompt, reference_image_urls: images, resolution: FILM_RESOLUTION, aspect_ratio: "9:16", duration: Math.min(20, Math.max(2, Math.ceil(seconds))), audio: false }),
  });
  return `film-${json.request_id as string}`;
}

export async function videoStatus(id: string): Promise<VideoStatus> {
  const film = id.startsWith("film-");
  if (film) id = id.slice(5);
  const wan = id.startsWith("wan-");
  if (wan) id = id.slice(4);
  // fal's status/result URLs use the model's base path (first two segments).
  const base = (film ? FILM_MODEL : wan ? WAN_MODEL : VIDEO_MODEL).split("/").slice(0, 2).join("/");
  const s = await fal(`${base}/requests/${id}/status`);
  if (s.status === "IN_QUEUE" || s.status === "IN_PROGRESS")
    return { status: "processing" };
  if (s.status !== "COMPLETED")
    return { status: "failed", error: String(s.status) };
  const result = await fal(`${base}/requests/${id}`);
  const url = result?.video?.url;
  return url
    ? { status: "done", url }
    : { status: "failed", error: result?.error ?? "No video returned" };
}

/** Kling 3.0 Omni: video straight from reference images (the jewelry as an element), with real multi-shot cuts. */
export const REFERENCE_MODEL =
  process.env.FAL_REFERENCE_MODEL ??
  "fal-ai/kling-video/o3/pro/reference-to-video";

export async function submitReferenceVideo(opts: {
  prompt: string;
  elements: { frontal: string; refs: string[] }[]; // data URLs
  images?: string[]; // style or model references (data URLs)
  shots?: { prompt: string; seconds: number }[];
  seconds: number;
  /** Rules every shot must keep (jewelry stays exact), prefixed to each shot in multi-shot mode. */
  rules?: string;
}): Promise<string> {
  // Kling O3 takes at most 4 references in total (elements + images).
  const images = (opts.images ?? []).slice(0, 1);
  const elements = opts.elements.slice(0, 4 - images.length);
  const body: Record<string, unknown> = {
    // Kling needs at least one reference image beside the frontal one.
    elements: elements.map((e) => ({
      frontal_image_url: e.frontal,
      reference_image_urls: e.refs.length ? e.refs.slice(0, 2) : [e.frontal],
    })),
    duration: String(Math.min(15, Math.max(3, opts.seconds))),
    aspect_ratio: "9:16",
    generate_audio: false,
  };
  if (images.length) body.image_urls = images;
  if (opts.shots && opts.shots.length > 1) {
    // Either prompt or multi_prompt, never both. Shot lengths are scaled to fill the clip.
    const total = opts.shots.reduce((n, x) => n + x.seconds, 0);
    let used = 0;
    body.shot_type = "customize";
    body.multi_prompt = opts.shots.map((x, i, all) => {
      const len =
        i === all.length - 1
          ? Math.max(1, opts.seconds - used)
          : Math.max(1, Math.round((x.seconds * opts.seconds) / total));
      used += len;
      // Kling allows 512 characters per shot: the rules come first, the shot fills the rest.
      const rules = (opts.rules ?? "").slice(0, 300);
      return {
        prompt: `${rules} ${x.prompt}`.trim().slice(0, 510),
        duration: String(len),
      };
    });
  } else {
    body.prompt = `${opts.rules ?? ""} ${opts.prompt}`.trim().slice(0, 2500);
  }
  const json = await fal(REFERENCE_MODEL, {
    method: "POST",
    body: JSON.stringify(body),
  });
  return json.request_id as string;
}

/** Nano Banana Pro on fal: Google's strongest picture model, paid from the fal balance instead of Google's. */
export const FAL_IMAGE_MODEL = process.env.FAL_IMAGE_MODEL ?? "fal-ai/nano-banana-pro/edit"; // Pro: best at copying real products

/**
 * Makes one image on fal from the prompt and reference images (data URLs), waiting for the result.
 * Returns it as a data URL, like the Gemini path, so callers don't care which service made it.
 */
export async function falImage(prompt: string, imageUrls: string[], aspectRatio: string, resolution: "1K" | "2K" = "1K"): Promise<string> {
  const key = process.env.FAL_KEY;
  if (!key) throw new Error("FAL_KEY is not set");
  // The "edit" version needs at least one photo; a picture described only in words uses the same model without it.
  const model = imageUrls.length ? FAL_IMAGE_MODEL : FAL_IMAGE_MODEL.replace(/\/edit$/, "");
  const res = await fetch(`https://fal.run/${model}`, {
    method: "POST",
    headers: { Authorization: `Key ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, ...(imageUrls.length ? { image_urls: imageUrls } : {}), aspect_ratio: aspectRatio, num_images: 1, output_format: "png", resolution }),
  });
  const json = (await res.json().catch(() => ({}))) as { images?: { url?: string }[]; detail?: unknown };
  if (!res.ok) throw new Error(`fal image error ${res.status}: ${typeof json.detail === "string" ? json.detail : JSON.stringify(json.detail ?? "")}`.slice(0, 300));
  const url = json.images?.[0]?.url;
  if (!url) throw new Error("fal returned no image");
  if (url.startsWith("data:")) return url;
  const img = await fetch(url);
  const type = img.headers.get("content-type") ?? "image/png";
  return `data:${type};base64,${Buffer.from(await img.arrayBuffer()).toString("base64")}`;
}
