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
): Promise<string> {
  const json = await fal(VIDEO_MODEL, {
    method: "POST",
    body: JSON.stringify({
      prompt,
      image_url: imageUrl,
      duration: seconds > 5 ? "10" : "5",
      ...(negative ? { negative_prompt: negative, cfg_scale: 0.6 } : {}),
    }),
  });
  return json.request_id as string;
}

export type VideoStatus =
  | { status: "processing" }
  | { status: "done"; url: string }
  | { status: "failed"; error: string };

/** Joins clips on fal's servers (fast, no browser work): the first `seconds[i]` of each clip, back to back. Returns "cut-<id>". */
export async function submitCut(
  urls: string[],
  seconds: number[],
): Promise<string> {
  // Compose plays whole clips, so each clip is trimmed first. Skip the first half second: video models start slow.
  // One at a time: in parallel, fal's file reader gets refused by its own CDN.
  const trimmed: string[] = [];
  for (const [i, url] of urls.entries())
    trimmed.push(
      await (async () => {
        const len = Math.max(1, Math.min(4.5, seconds[i] ?? 2));
        // fal sometimes fails to read a fresh file on the first try: retry a few times.
        let res: Response | null = null;
        let json: { video?: { url?: string }; detail?: unknown } = {};
        for (let attempt = 0; attempt < 4; attempt++) {
          if (attempt) await new Promise((r) => setTimeout(r, 1500 * attempt));
          res = await fetch(
            "https://fal.run/fal-ai/workflow-utilities/trim-video",
            {
              method: "POST",
              headers: {
                Authorization: `Key ${process.env.FAL_KEY}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                video_url: url,
                start_time: 0.4,
                duration: len,
              }),
            },
          );
          json = await res.json().catch(() => ({}));
          if (res.ok && json?.video?.url) break;
        }
        if (!res) throw new Error("trim failed");
        if (!res.ok || !json?.video?.url)
          throw new Error(
            `Couldn't trim shot ${i + 1}: ${res.status} ${JSON.stringify(json.detail ?? json).slice(0, 200)}`,
          );
        return json.video.url as string;
      })(),
    );
  urls = trimmed;
  let t = 0;
  const keyframes = urls.map((url, i) => {
    const duration = Math.round(
      Math.max(1, Math.min(4.5, seconds[i] ?? 2)) * 1000,
    );
    const k = { timestamp: t, duration, url };
    t += duration;
    return k;
  });
  const json = await fal("fal-ai/ffmpeg-api/compose", {
    method: "POST",
    body: JSON.stringify({
      tracks: [{ id: "movie", type: "video", keyframes }],
    }),
  });
  return `cut-${json.request_id as string}`;
}

export async function videoStatus(id: string): Promise<VideoStatus> {
  const cut = id.startsWith("cut-");
  if (cut) id = id.slice(4);
  // fal's status/result URLs use the model's base path (first two segments).
  const base = cut
    ? "fal-ai/ffmpeg-api"
    : VIDEO_MODEL.split("/").slice(0, 2).join("/");
  const s = await fal(`${base}/requests/${id}/status`);
  if (s.status === "IN_QUEUE" || s.status === "IN_PROGRESS")
    return { status: "processing" };
  if (s.status !== "COMPLETED")
    return { status: "failed", error: String(s.status) };
  const result = await fal(`${base}/requests/${id}`);
  const url = result?.video?.url ?? result?.video_url;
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
