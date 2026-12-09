/**
 * Minimal Gemini REST client. Runs on the server only: the API key never reaches the browser.
 * Model names are read from env so they can be swapped without code changes.
 */

const API = "https://generativelanguage.googleapis.com/v1beta/models";

export const TEXT_MODEL = process.env.GEMINI_TEXT_MODEL ?? "gemini-3.5-flash-lite";
export const IMAGE_MODEL = process.env.GEMINI_IMAGE_MODEL ?? "gemini-3.1-flash-image";

export function hasGeminiKey(): boolean {
  return Boolean(process.env.GEMINI_API_KEY);
}

export type Part =
  | { text: string }
  | { inline_data: { mime_type: string; data: string } };

type GeminiResponse = {
  candidates?: {
    content?: { parts?: { text?: string; inlineData?: { mimeType: string; data: string } }[] };
    finishReason?: string;
  }[];
  promptFeedback?: { blockReason?: string };
  error?: { message: string };
};

async function call(model: string, parts: Part[], generationConfig: object): Promise<GeminiResponse> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not set");
  const res = await fetch(`${API}/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig }),
  });
  const json = (await res.json()) as GeminiResponse;
  if (!res.ok) throw new Error(json.error?.message ?? `Gemini error ${res.status}`);
  if (json.promptFeedback?.blockReason) throw new Error(`Blocked: ${json.promptFeedback.blockReason}`);
  return json;
}

/** Asks the text model for JSON and returns the parsed object (validate it with Zod afterwards). */
export async function generateJson(parts: Part[]): Promise<unknown> {
  const json = await call(TEXT_MODEL, parts, { responseMimeType: "application/json", temperature: 0.4 });
  const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
  return JSON.parse(text);
}

/** Asks the image model for one image and returns it as a data URL. */
export const ASPECT_RATIOS = ["4:5", "1:1", "9:16"] as const;
export type AspectRatio = (typeof ASPECT_RATIOS)[number];

export async function generateImage(parts: Part[], aspectRatio: AspectRatio = "4:5"): Promise<string> {
  const json = await call(IMAGE_MODEL, parts, { responseModalities: ["IMAGE"], imageConfig: { aspectRatio } });
  const img = json.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData;
  if (!img) throw new Error(`No image returned (${json.candidates?.[0]?.finishReason ?? "unknown reason"})`);
  return `data:${img.mimeType};base64,${img.data}`;
}

/** Converts a data URL (for example a generated shot) into an inline part. */
export function dataUrlToPart(url: string): Part {
  const m = /^data:([^;]+);base64,(.+)$/.exec(url);
  if (!m) throw new Error("Expected a base64 data URL");
  return { inline_data: { mime_type: m[1], data: m[2] } };
}

/** Converts an uploaded File into an inline part Gemini can read. */
export async function fileToPart(file: File): Promise<Part> {
  const data = Buffer.from(await file.arrayBuffer()).toString("base64");
  return { inline_data: { mime_type: file.type || "application/octet-stream", data } };
}
