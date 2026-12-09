import { friendlyGeminiError } from "./gemini";
/**
 * Image-to-video with Gemini Omni Flash, on the same GEMINI_API_KEY as photos.
 * Used when FAL_KEY isn't set. The call is synchronous (about 1–2 minutes); the video comes
 * back as a Files API URI that we stream to the browser through /api/video/file/[id].
 */

const BASE = "https://generativelanguage.googleapis.com/v1beta";
export const OMNI_MODEL = process.env.GEMINI_VIDEO_MODEL ?? "gemini-omni-1.1-flash";

function key(): string {
  const k = process.env.GEMINI_API_KEY;
  if (!k) throw new Error("GEMINI_API_KEY is not set");
  return k;
}

type Content = { type?: string; uri?: string; data?: string; mime_type?: string };
type Interaction = { steps?: { type?: string; content?: Content[] }[]; error?: { message?: string } };

export type VideoInput = { type: "text"; text: string } | { type: "image"; data: string; mime_type: string };

/** Makes the video from one start frame and returns its Files API id (e.g. "abc123"). */
export async function makeGeminiVideo(imageDataUrl: string, prompt: string): Promise<string> {
  const match = /^data:(image\/[\w.+-]+);base64,(.+)$/.exec(imageDataUrl);
  if (!match) throw new Error("Unsupported image");
  return makeGeminiVideoFrom([
    { type: "image", data: match[2], mime_type: match[1] },
    { type: "text", text: prompt },
  ]);
}

/** Makes the video straight from labeled reference images (jewelry, model, outfit) and text. */
export async function makeGeminiVideoFrom(input: VideoInput[]): Promise<string> {
  const res = await fetch(`${BASE}/interactions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key() },
    body: JSON.stringify({
      model: OMNI_MODEL,
      input,
      response_format: { type: "video", aspect_ratio: "9:16", delivery: "uri" },
      background: false,
      store: true, // required by Gemini for URI delivery
      stream: false,
    }),
  });
  const json = (await res.json().catch(() => ({}))) as Interaction;
  if (!res.ok) throw new Error(friendlyGeminiError(json.error?.message ?? `Gemini video error ${res.status}`));
  for (const step of json.steps ?? []) {
    for (const c of step.content ?? []) {
      if (c.type === "video" && c.uri) {
        const id = c.uri.split("/").pop()?.split(":")[0];
        if (id) return id;
      }
    }
  }
  throw new Error("No video came back. Try again or change the shot.");
}

export async function geminiFileState(id: string): Promise<"ACTIVE" | "PROCESSING" | "FAILED"> {
  const res = await fetch(`${BASE}/files/${id}`, { headers: { "x-goog-api-key": key() } });
  const json = (await res.json().catch(() => ({}))) as { state?: string; error?: { message?: string } };
  if (!res.ok) throw new Error(json.error?.message ?? `File check failed ${res.status}`);
  return json.state === "ACTIVE" ? "ACTIVE" : json.state === "FAILED" ? "FAILED" : "PROCESSING";
}

export function geminiFileDownload(id: string): Promise<Response> {
  return fetch(`${BASE}/files/${id}:download?alt=media`, { headers: { "x-goog-api-key": key() } });
}
