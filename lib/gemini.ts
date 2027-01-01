/**
 * Minimal Gemini REST client. Runs on the server only: the API key never reaches the browser.
 * Model names are read from env so they can be swapped without code changes.
 */

import { LENGTH_QUESTION, lengthInWords, lengthLine } from "./necklace";

const API = "https://generativelanguage.googleapis.com/v1beta/models";

export const TEXT_MODEL = process.env.GEMINI_TEXT_MODEL ?? "gemini-3.5-flash-lite";
export const IMAGE_MODEL = process.env.GEMINI_IMAGE_MODEL ?? "gemini-3.1-flash-image";

export function hasGeminiKey(): boolean {
  return Boolean(process.env.GEMINI_API_KEY || process.env.GEMINI_FREE_API_KEY);
}

export type Part =
  | { text: string }
  | { inline_data: { mime_type: string; data: string }; /** How many pictures per second Gemini looks at; it uses 1 when this is left out. */ video_metadata?: { fps: number } };

/** Pictures per second for reading a short video closely: quick cuts and camera shakes are lost at Gemini's usual 1. */
export function videoFps(seconds: number): number {
  return Math.min(12, Math.max(2, Math.round(240 / Math.max(1, seconds))));
}

type GeminiResponse = {
  candidates?: {
    content?: { parts?: { text?: string; inlineData?: { mimeType: string; data: string } }[] };
    finishReason?: string;
  }[];
  promptFeedback?: { blockReason?: string };
  error?: { message: string };
  /** Which model answered (added here). */
  by?: string;
};

/**
 * Keys to try, in order. Text work (reading Reels, briefs, plans, checks) goes first through the optional
 * free-tier key (GEMINI_FREE_API_KEY, from a project with no billing), so it costs nothing; if that key is
 * rate-limited or the model isn't on the free tier, the paid key takes over. Images always use the paid key.
 */
function keysFor(text: boolean): string[] {
  const paid = process.env.GEMINI_API_KEY;
  const free = process.env.GEMINI_FREE_API_KEY;
  const keys = text && free ? [free, paid] : [paid];
  return keys.filter((k): k is string => Boolean(k));
}

async function callWith(key: string, model: string, body: object): Promise<GeminiResponse> {
  const res = await fetch(`${API}/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as GeminiResponse;
  if (!res.ok) throw new Error(friendlyGeminiError(json.error?.message ?? `Gemini error ${res.status}`));
  if (json.promptFeedback?.blockReason) throw new Error(`Blocked: ${json.promptFeedback.blockReason}`);
  return json;
}

async function call(model: string, parts: Part[], generationConfig: object, text = true, extra: object = {}): Promise<GeminiResponse> {
  const keys = keysFor(text);
  if (!keys.length) throw new Error("GEMINI_API_KEY is not set");
  const body = { contents: [{ role: "user", parts }], generationConfig, ...extra };
  // Every model has its own free amount per minute and per day. When one is used up, a model of the same kind takes over
  // on the free key; only then the paid key is asked.
  const spare = text && process.env.GEMINI_FREE_API_KEY ? (SPARE_MODELS.find((g) => g.includes(model)) ?? []).filter((m) => m !== model) : [];
  const tries = keys.flatMap((key, i) => [{ key, model }, ...(i === 0 ? spare.map((m) => ({ key, model: m })) : [])]);
  let first: unknown;
  for (const [i, t] of tries.entries()) {
    try {
      const json = await callWith(t.key, t.model, body);
      json.by = t.model;
      return json;
    } catch (err) {
      if (err instanceof Error && err.message.startsWith("Blocked:")) throw err;
      // What went wrong with the model that was asked for says more than what a spare one or an empty balance says.
      if (i === 0) first = err;
      if (i === 0 && !isBusy(err)) { const paid = tries.find((q) => q.key !== t.key); if (!paid) throw err; return callWith(paid.key, paid.model, body).catch(() => { throw err; }); }
    }
  }
  throw first;
}

/** Models that can stand in for each other on the free tier: the strong ones and the quick ones, best first. */
const SPARE_MODELS = [
  [process.env.GEMINI_VIDEO_MODEL ?? "gemini-3.8-flash", "gemini-3.6-flash", "gemini-3-flash-preview"],
  [TEXT_MODEL, "gemini-3.1-flash-lite"],
];

/** Used up, too many at once, or overloaded: another model can help. A wrong question stays wrong. */
const isBusy = (err: unknown) => /paused|busy|quota|exhausted|overloaded|unavailable|high demand|rate limit|too many|try again|not found|not supported|internal|error 5\d\d/i.test(err instanceof Error ? err.message : "");

/** Asks the text model for JSON and returns the parsed object (validate it with Zod afterwards). */
/** A stronger model for watching videos closely; falls back to the text model if it isn't available. */
export const VIDEO_MODEL = process.env.GEMINI_VIDEO_MODEL ?? "gemini-3.8-flash"; // newest Flash: best video reading on the free tier

export async function generateJson(parts: Part[], opts: { model?: string; temperature?: number; /** Simple looking, where somebody waits for it: no long thinking first. */ quick?: boolean; /** Only the model asked for, no second one. */ alone?: boolean; /** Told which model answered. */ answered?: (model: string) => void } = {}): Promise<unknown> {
  const config = { responseMimeType: "application/json", temperature: opts.temperature ?? 0.4, ...(opts.quick ? { thinkingConfig: { thinkingLevel: "low" } } : {}) };
  let json: GeminiResponse;
  try {
    json = await call(opts.model ?? TEXT_MODEL, parts, config);
    opts.answered?.(json.by ?? opts.model ?? TEXT_MODEL);
  } catch (err) {
    // A model that can't take a frame rate still reads the video at its own pace.
    if (parts.some((p) => "video_metadata" in p) && /video_?metadata|fps|frame rate|processing mode/i.test(err instanceof Error ? err.message : "")) {
      console.warn("generateJson: reading without a frame rate:", err);
      return generateJson(parts.map((p) => ("inline_data" in p ? { inline_data: p.inline_data } : p)), opts);
    }
    // A model that can't be told how long to think answers in its own time.
    if (opts.quick && /thinking/i.test(err instanceof Error ? err.message : "")) return generateJson(parts, { ...opts, quick: false });
    if (opts.alone || !opts.model || opts.model === TEXT_MODEL) throw err;
    console.warn(`generateJson: ${opts.model} failed, using ${TEXT_MODEL}:`, err);
    json = await call(TEXT_MODEL, parts, config);
    opts.answered?.(json.by ?? TEXT_MODEL);
  }
  const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
  return JSON.parse(text);
}

/**
 * A question somebody is waiting for, put to two readers at once. The stronger one counts when it is there within `first`
 * milliseconds; otherwise the quick one's answer is used, and only then the strong one's late answer. `use` turns an
 * answer into what is needed, or null when it makes no sense, so a strange answer never stands in the way of a good one.
 */
export async function askBoth<T>(parts: Part[], use: (answer: unknown) => T | null, first = 16_000, last = 26_000): Promise<{ value: T | null; why: string }> {
  const started = Date.now(), notes: string[] = [];
  const read = (asked: string) => {
    let model = asked;
    return generateJson(parts, { model: asked, temperature: 0, quick: true, alone: true, answered: (m) => (model = m) })
      .then((a) => {
        const v = use(a);
        notes.push(`${model} ${((Date.now() - started) / 1000).toFixed(1)}s ${v === null ? `unclear: ${(JSON.stringify(a) ?? "").slice(0, 300)}` : "ok"}`);
        return v;
      })
      .catch((e) => { notes.push(`${model} ${((Date.now() - started) / 1000).toFixed(1)}s ${e instanceof Error ? e.message.slice(0, 200) : "failed"}`); return null; });
  };
  const until = (ms: number) => new Promise<null>((done) => setTimeout(() => done(null), Math.max(0, started + ms - Date.now())).unref?.());
  const strong = read(VIDEO_MODEL), fast = read(TEXT_MODEL);
  const value = (await Promise.race([strong, until(first)])) ?? (await Promise.race([fast, until(last)])) ?? (await Promise.race([strong, until(last)]));
  if (value === null) console.warn("askBoth: no answer:", notes.join(" | "));
  return { value, why: notes.join(" | ") || "too late" };
}

/** Writes an exact, reproducible description of one jewelry piece from its photos. */
export async function describePiece(type: string, photos: Part[]): Promise<string> {
  // A necklace's length is measured on its own by the stronger model; the rest never waits long for it.
  const necklace = type === "necklace";
  const length = necklace ? askBoth([...photos, { text: LENGTH_QUESTION }], (a) => lengthInWords(a) || null, 18_000, 28_000).then((r) => r.value ?? "") : "";
  const json = await call(
    TEXT_MODEL,
    [
      ...photos,
      {
        text: `These photos show one ${type} (some may show it worn). Describe ONLY the ${type}, so an artist who cannot see the photos could reproduce it exactly. Cover: overall silhouette and what it depicts; HOW IT IS WORN, read from the worn photos (for an earring: what sits on the front of the earlobe, what goes through the piercing, what hangs from the back or below the lobe, and whether it hangs from a hook or loop or is a front-and-back design threaded through the ear); every element in order from the top to the bottom; material and color; finish (shiny, matte, hammered); thickness of wire or parts; size relative to the ear, finger, wrist or neck; asymmetry; anything it is NOT (for example: no stones, no chain). ${necklace ? "Do not say how long it is or where on the body it ends. " : ""}Plain sentences, at most 110 words. No praise, no people.`,
      },
    ],
    { temperature: 0.2 },
  );
  const words = (json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "").trim();
  return [lengthLine(await length), words].filter(Boolean).join(" ").slice(0, 900);
}

/** Compares a generated shot's jewelry with the product photos. */
export async function checkJewelryMatch(
  productParts: Part[],
  shotDataUrl: string,
  /** What the shot asked for, when it may leave the jewelry out (for example only a flower in a hand). */
  shot?: string,
): Promise<{ match: boolean; problems: string; major: boolean }> {
  const json = (await generateJson([
    { text: "PRODUCT photos (the real jewelry):" },
    ...productParts,
    { text: "GENERATED photo:" },
    dataUrlToPart(shotDataUrl),
    {
      text: `Is the jewelry in the GENERATED photo the same design as in the PRODUCT photos? Be strict about silhouette, every line and curve, open versus closed shapes, number of elements, added or missing parts, metal color and thickness. Ignore the person, pose, lighting and background. Answer JSON {"match": true|false, "major": true|false, "problems": "the specific differences, or empty"}. major is true only when someone who owns this piece would say it is a different design (wrong silhouette, added or missing parts, wrong metal color); small differences in angle, light, thickness or tiny details are not major.${shot ? ` The shot asked for: "${shot}". If it does not name the jewelry and none is visible in the GENERATED photo, answer match true.` : ""}`,
    },
  ])) as { match?: boolean; problems?: string; major?: boolean };
  return { match: json.match !== false, major: json.match === false && json.major !== false, problems: String(json.problems ?? "").slice(0, 400) };
}

/** Turns Google billing and quota errors into a message customers can see (details go to the logs). */
export function friendlyGeminiError(message: string): string {
  if (/prepayment credits|billing|quota|spend(ing)? cap|RESOURCE_EXHAUSTED|exhausted/i.test(message)) {
    console.error("Gemini billing/quota error:", message);
    // Say which limit it is, so the owner knows what to fix (the cap, the prepaid balance, or just wait).
    if (/spend(ing)? cap/i.test(message)) return "The AI is paused: the app's monthly Gemini spending cap was reached. Raise it in Google AI Studio (Spend tab).";
    // "You exceeded your current quota, please check your plan and billing details": the free amount, not the balance.
    if (/exceeded your current quota|free.?tier/i.test(message)) return "The AI's free amount is used up for now (too many requests). Please try again in a minute.";
    if (/prepayment|credits|billing/i.test(message)) return "The AI is paused: the app's Gemini prepaid balance has run out. Add credits in Google AI Studio (Billing).";
    return "The AI is busy right now (too many requests). Please try again in a minute.";
  }
  return message;
}

/** Asks the text model a question it answers with Google Search, returning plain text and source links. */
export async function searchGrounded(prompt: string): Promise<{ text: string; sources: { title: string; url: string }[] }> {
  type Grounded = GeminiResponse & {
    candidates?: { groundingMetadata?: { groundingChunks?: { web?: { uri?: string; title?: string } }[] } }[];
  };
  const json = (await call(TEXT_MODEL, [{ text: prompt }], { temperature: 0.6 }, true, { tools: [{ google_search: {} }] })) as Grounded;
  const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
  const sources = (json.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [])
    .map((c) => ({ title: c.web?.title ?? "", url: c.web?.uri ?? "" }))
    .filter((s) => s.url)
    .slice(0, 6);
  return { text, sources };
}

/** Asks the image model for one image and returns it as a data URL. */
export const ASPECT_RATIOS = ["4:5", "1:1", "9:16"] as const;
export type AspectRatio = (typeof ASPECT_RATIOS)[number];

/**
 * Pictures: Google directly (IMAGE_PROVIDER=gemini), fal (IMAGE_PROVIDER=fal), or by default Google with fal as
 * the fallback when Google's balance or cap stops it, so the app keeps working on the fal balance.
 */
export async function generateImage(parts: Part[], aspectRatio: AspectRatio = "4:5", size: "1K" | "2K" = "1K"): Promise<string> {
  const provider = process.env.IMAGE_PROVIDER ?? "auto";
  if (provider === "fal") return falFromParts(parts, aspectRatio, size);
  try {
    return await geminiImage(parts, aspectRatio, size);
  } catch (err) {
    const paused = err instanceof Error && /paused|busy|quota|billing|credits|cap|GEMINI_API_KEY/i.test(err.message);
    if (provider === "auto" && paused && process.env.FAL_KEY) {
      console.warn("generateImage: Google paused, using fal:", err instanceof Error ? err.message : err);
      return falFromParts(parts, aspectRatio, size);
    }
    throw err;
  }
}

/** fal takes one prompt plus a list of images: each image's place in the text becomes "(image N)". */
async function falFromParts(parts: Part[], aspectRatio: AspectRatio, size: "1K" | "2K"): Promise<string> {
  const { falImage } = await import("./fal");
  const urls: string[] = [];
  const text = parts
    .map((p) => {
      if ("text" in p) return p.text;
      urls.push(`data:${p.inline_data.mime_type};base64,${p.inline_data.data}`);
      return `(image ${urls.length})`;
    })
    .join("\n");
  return falImage(text, urls, aspectRatio, size);
}

async function geminiImage(parts: Part[], aspectRatio: AspectRatio, size: "1K" | "2K"): Promise<string> {
  const json = await call(IMAGE_MODEL, parts, { responseModalities: ["IMAGE"], imageConfig: { aspectRatio, ...(size === "2K" ? { imageSize: size } : {}) } }, false);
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
export async function fileToPart(file: File, video?: { fps: number }): Promise<Part> {
  const data = Buffer.from(await file.arrayBuffer()).toString("base64");
  return { inline_data: { mime_type: file.type || "application/octet-stream", data }, ...(video && file.type.startsWith("video/") ? { video_metadata: { fps: video.fps } } : {}) };
}
