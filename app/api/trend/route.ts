import { checkLimit } from "@/lib/limits";
import { currentUserId } from "@/lib/credits";
import { VIDEO_MODEL, generateJson, hasGeminiKey, type Part } from "@/lib/gemini";
import { readReferenceLink } from "@/lib/product-link";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { TrendSchema } from "@/lib/trends";
import { z } from "zod";

export const maxDuration = 120;

const Body = z.object({
  path: z.string().max(300).optional(), // a file the user uploaded to their own storage folder
  link: z.string().url().max(1000).optional(),
});


/** POST { path } or { link } → a breakdown of why a Reel works, plus a recipe to remake it with your jewelry. */
export async function POST(request: Request) {
  const limited = checkLimit(request, "brief");
  if (limited) return limited;
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success || (!body.data.path && !body.data.link)) {
    return Response.json({ error: "Upload a Reel or paste its link." }, { status: 400 });
  }
  if (!hasGeminiKey()) return Response.json({ error: "The AI isn't set up yet." }, { status: 503 });
  const uid = await currentUserId();
  if (!uid) return Response.json({ error: "Sign in to save trends." }, { status: 401 });

  const parts: Part[] = [];
  let note = "";
  let seen: "video" | "image" | "caption" = "video";
  let captionTags: string[] = [];
  if (body.data.path) {
    if (!body.data.path.startsWith(`${uid}/`)) return Response.json({ error: "Unknown file." }, { status: 403 });
    const admin = supabaseAdmin();
    if (!admin) return Response.json({ error: "Storage isn't set up." }, { status: 503 });
    const { data, error } = await admin.storage.from("shoots").download(body.data.path);
    if (error || !data) return Response.json({ error: "Couldn't read the upload." }, { status: 502 });
    if (data.size > 19_000_000) return Response.json({ error: "Keep the video under 19 MB." }, { status: 413 });
    parts.push({ inline_data: { mime_type: data.type || "video/mp4", data: Buffer.from(await data.arrayBuffer()).toString("base64") } });
    await admin.storage.from("shoots").remove([body.data.path]); // analysed; no need to keep someone else's video
  } else if (body.data.link) {
    const found = await readReferenceLink(body.data.link);
    for (const m of found.media) parts.push({ inline_data: { mime_type: m.mime, data: m.data } });
    if (found.text) parts.push({ text: `Caption: ${found.text}` });
    // The post's real hashtags, straight from its caption (never AI-invented).
    captionTags = [...new Set([...found.text.matchAll(/#([\p{L}\p{N}_]{2,40})/gu)].map((m) => m[1].toLowerCase()))].slice(0, 8);
    seen = found.media.some((m) => m.mime.startsWith("video/")) ? "video" : found.media.length ? "image" : "caption";
    if (seen === "image") note = "Only the cover image could be read from the link, so the moves and pacing are best guesses. Save the Reel and upload it for an exact breakdown.";
    if (!found.media.length) {
      if (!found.text) {
        return Response.json(
          { error: "That app hides its videos from other websites. Save the Reel to your phone and upload it instead." },
          { status: 422 },
        );
      }
      note = "Only the caption could be read; upload the video for a full breakdown.";
    }
  }

  const what =
    seen === "video"
      ? "You are given the whole video. Watch it from start to end and log every shot exactly as it appears."
      : seen === "image"
        ? "You are given ONLY the cover image and caption, not the video. Do not invent cuts, camera moves or timing you cannot see: say what the cover shows and mark anything else as a guess."
        : "You are given ONLY the caption, not the video. Base everything on the caption and say clearly that the video wasn't seen.";
  parts.push({
    text: `You are a social media creative strategist for small jewelry brands. ${what}
Be accurate before being clever: describe only what is really on screen. Then explain why it works, so a jewelry brand can remake the idea with its own pieces (never copy people, logos or text).
Return JSON with:
- shots: the real shot-by-shot log, in order, each {time: "0.0-1.2s", what: "framing, subject, camera move, action, transition into the next shot, any on-screen text"}; for a cover image only, one entry describing the image
- seen: "${seen}"
- name: a short catchy name for the trend format (max 6 words)
- hook: what grabs attention in the first 1-2 seconds
- moves: camera angles, lens, cuts, transitions and pacing, concretely
- feel: lighting, setting, styling, mood
- music: the kind of audio and how it is cut to the visuals (no song names)
- hashtags: if the video or caption shows hashtags, copy them exactly; otherwise suggest 3-5 SPECIFIC niche tags that name this exact format or style (without #), never generic giant tags like jewelry, earrings, earstack, fyp, viral
- search: a short phrase that finds real examples of this format on TikTok
- recipe: a 3-4 shot plan for an 8-second vertical Reel that follows the real shots above (same order, framing, moves and pacing) with the brand's own jewelry as the hero ("Shot 1 (0-2s): ... Cut to Shot 2 ...")`,
  });
  try {
    const raw = TrendSchema.parse(await generateJson(parts, { model: seen === "video" ? VIDEO_MODEL : undefined, temperature: 0.2 }));
    const trend = captionTags.length
      ? { ...raw, seen, hashtags: captionTags, hashtagSource: "caption" as const }
      : { ...raw, seen, hashtagSource: "suggested" as const };
    return Response.json({ trend, note: note || undefined });
  } catch (err) {
    return Response.json({ error: `Couldn't analyse it: ${err instanceof Error ? err.message : "unknown error"}` }, { status: 502 });
  }
}
