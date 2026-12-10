import { readReferenceLink } from "@/lib/product-link";
import { checkLimit } from "@/lib/limits";
import { BriefSchema, JEWELRY, PiecesSchema, maxPiecesFor, bodiesFor, listPieces, piecesScale, type Brief, type Piece } from "@/lib/brief";
import { VIDEO_MODEL, fileToPart, generateJson, hasGeminiKey, type Part } from "@/lib/gemini";

export const maxDuration = 120;

const MAX_REFERENCE_BYTES = 20 * 1024 * 1024; // Gemini inline limit per request

const DEMO_BRIEF: Brief = {
  lighting: "Soft window light from the left, late afternoon, gentle shadows",
  framing: JEWELRY.earring.framing,
  pose: JEWELRY.earring.pose,
  background: "Warm cream plaster wall, slightly out of focus",
  palette: ["cream", "terracotta", "gold"],
  mood: "quiet, editorial, warm",
  camera: "static",
  music: { style: "warm lo-fi with soft keys", bpm: 88, search: ["lofi chill piano", "warm lofi beat", "soft jazzy lofi"] },
};

function demoBrief(pieces: Piece[], noModel: boolean): Brief {
  if (noModel) {
    return {
      ...DEMO_BRIEF,
      framing: "Close still life, every piece in sharp focus, shallow depth of field",
      pose: "Pieces arranged on a cream linen surface with a soft shadow, no person",
    };
  }
  if (pieces.length === 1) {
    const j = JEWELRY[pieces[0].type];
    return { ...DEMO_BRIEF, framing: j.framing, pose: j.pose };
  }
  return {
    ...DEMO_BRIEF,
    framing: `Portrait framed so the ${bodiesFor(pieces)} are all clearly visible`,
    pose: "Hand raised near the face, head turned slightly, hair pushed back",
  };
}

const instructions = (pieces: Piece[], noModel: boolean) => `You are an art director for a jewelry brand. Study the style reference and describe how to recreate its look in a new photo of ${
  noModel
    ? `${listPieces(pieces)} with no person in the shot (still life, flat lay or display); use the pose key for how the pieces are arranged`
    : `a model wearing ${listPieces(pieces)}${pieces.length > 1 ? " together as one styled look" : ""}`
}.
Return JSON with exactly these keys: lighting, framing, pose, background, palette (array of 2-6 plain color names), mood (2-5 words), camera, music.\nmusic is an object for the 5-second video soundtrack that fits the mood: style (genre and feel), bpm (integer), search (2-3 short search phrases for royalty-free music libraries).
If the reference is a video, set camera to its camera movement and pacing (for example "slow push-in, 2 cuts in 5 seconds"); otherwise set camera to "static".
${noModel ? "Always frame the shot so every piece is clearly visible." : `Always frame the shot so the ${bodiesFor(pieces)} and every piece are clearly visible.`}
${pieces.some((p) => p.mismatched) ? "Some earrings are a mismatched pair (left and right differ): frame the shot so both ears are visible, e.g. straight-on or a slight turn.\n" : ""}The reference is only for the look (light, framing, pose, setting, color, mood). Do not describe or reuse any jewelry shown in it: the user's own pieces replace it.`;

export async function POST(request: Request) {
  const limited = checkLimit(request, "brief");
  if (limited) return limited;
  const form = await request.formData();

  let pieces: Piece[];
  try {
    pieces = PiecesSchema.parse(JSON.parse(String(form.get("pieces") ?? "[]")));
  } catch {
    return Response.json({ error: "Add at least one piece." }, { status: 400 });
  }
  // Until accounts exist (M4), everyone is on the free plan.
  const limit = maxPiecesFor("free");
  if (pieces.length > limit) {
    return Response.json({ error: `Basic combines up to ${limit} pieces. Members can combine up to 10.` }, { status: 403 });
  }

  const reference = form.get("reference");
  const link = String(form.get("referenceLink") ?? "").trim();
  const storyline = String(form.get("storyline") ?? "").trim().slice(0, 1000);
  const hasFile = reference instanceof File && reference.size > 0;
  const noReference = !hasFile && !link && !storyline;
  if (hasFile && reference.size > MAX_REFERENCE_BYTES) {
    return Response.json({ error: "The reference file must be 20 MB or smaller." }, { status: 413 });
  }

  const noModel = form.get("noModel") === "1";
  const scene = noModel ? String(form.get("sceneDescription") ?? "").trim().slice(0, 500) : "";
  const scale = noModel
    ? "Keep every piece's exact proportions as shown in its product photos."
    : piecesScale(pieces);

  if (!hasGeminiKey()) {
    const base = scene ? { ...demoBrief(pieces, noModel), background: scene } : demoBrief(pieces, noModel);
    const brief = storyline ? { ...base, camera: `Follows the storyline: ${storyline}` } : base;
    return Response.json({ brief, scale, demo: true });
  }

  const parts: Part[] = [{ text: instructions(pieces, noModel) }];
  if (scene) parts.push({ text: `The user described the setting they want; follow it for background, props and arrangement: ${scene}` });
  if (hasFile) parts.push(await fileToPart(reference));
  let linkNote = "";
  let linkVideo = false;
  if (link && !hasFile) {
    const found = await readReferenceLink(link);
    linkVideo = found.media.some((m) => m.mime.startsWith("video/"));
    if (found.media.length) {
      parts.push({ text: "Style reference from the user's link:" });
      for (const m of found.media) parts.push({ inline_data: { mime_type: m.mime, data: m.data } });
      if (found.text) parts.push({ text: `Its caption: ${found.text}` });
    } else {
      linkNote = "Couldn't open that link (the app hides it). For the video to follow your example, upload the video or a screenshot instead.";
      if (found.text) parts.push({ text: `Style reference caption from the user's link: ${found.text}` });
    }
  }
  if (noReference) {
    parts.push({
      text: "The user gave no style reference: invent a fresh, on-trend, scroll-stopping editorial look for this jewelry yourself (bold but flattering light, a setting and palette that make the pieces pop), as a top fashion art director would.",
    });
  }
  if (storyline) {
    parts.push({
      text: `The user also wrote this storyline for the video. Design the look to fit it, and set camera to a 5-second shot plan that tells it (movement, what happens, pacing): ${storyline}`,
    });
  }

  try {
    // A reference VIDEO is also watched beat by beat and turned into a storyline for this jewelry,
    // so the plan copies its format (the brief alone only captures the look).
    const isVideo = hasFile && reference.type.startsWith("video/");
    const planFromVideo = isVideo
      ? generateJson(
          [
            await fileToPart(reference),
            {
              text: `Watch this whole Reel closely, frame by frame. First work out its FORMAT: the repeating trick or transition (what happens in each beat, what the camera and any hand in frame do, what changes between beats: location, outfit, item), how many beats, how long each lasts and how the cuts land.
Then write a storyline that recreates exactly that format for ONE brand's own jewelry: ${listPieces(pieces)}. It is always THE SAME piece(s) from the brand's photos: never invent other jewelry, never change its color, material or design; call it "the earrings" (or the piece's type), never describe what it looks like. ${noModel ? "No person appears." : "One and the same model in every shot."} Keep the same trick, order, pacing and transitions, and put the brand's piece wherever the Reel uses its items (for example: if a hand holds out an item and then a person appears with it, the hand holds out the piece, then she appears wearing it while the hand in frame still holds the piece). Whatever changes between beats in the Reel (location, outfit) changes here too. Use 4 to 6 shots for an 8-second Reel, written as "Shot 1 (0-1.3s): ..." with each shot under 120 characters: who and what is in frame, where, the camera.
Return JSON {"format": "one short sentence naming the trick", "storyline": "the shot list, at most 850 characters"}.`,
            },
          ],
          { model: VIDEO_MODEL, temperature: 0.2 },
        ).catch(() => null)
      : Promise.resolve(null);
    const [raw, planned] = await Promise.all([generateJson(parts), planFromVideo]);
    const p = planned as { format?: string; storyline?: string } | null;
    const referencePlan = p?.storyline ? `${p.format ? `${p.format} ` : ""}${p.storyline}`.slice(0, 1000) : undefined;
    // Only a reference with real motion (a video) can be copied shot for shot; a cover image only sets the look.
    const sawVideo = (hasFile && reference.type.startsWith("video/")) || linkVideo;
    const brief = { ...BriefSchema.parse(raw), reference: sawVideo };
    if (link && !hasFile && !linkVideo && !linkNote) {
      linkNote = "That link only shared its cover image, so the app copies the look but not the moves. To copy the Reel shot for shot, save it to your phone and upload the video.";
    }
    return Response.json({ brief, scale, demo: false, note: linkNote || undefined, referencePlan });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return Response.json({ error: `Couldn't read the reference: ${message}` }, { status: 502 });
  }
}
