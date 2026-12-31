import { checkLimit } from "@/lib/limits";
import { chargeFilm, currentUserId, currentUserIsOwner, refundCredits } from "@/lib/credits";
import { hasFalKey, submitVideo, submitWanClip } from "@/lib/fal";
import { MAX_MOTION } from "@/lib/motion-prompt";
import { SCENE_SHOOTS } from "@/lib/packs";
import { checkVideoPass, filmTicket } from "@/lib/pass";
import { z } from "zod";

export const maxDuration = 60;

const Body = z.object({
  image: z.string().startsWith("data:image/").max(2_000_000),
  /** Optional approved end frame: the clip moves from image to end, so faces stay known. */
  end: z.string().startsWith("data:image/").max(2_000_000).optional(),
  /** How the shot moves: the text the user saw and could change next to the still. */
  prompt: z.string().min(1).max(MAX_MOTION),
  pass: z.string().max(200),
  /** Which scene this is, from 0. Its first clip is included with the stills; filming it again costs 1 shoot. */
  scene: z.number().int().min(0).max(5),
  /** This scene's own text asks for one thing to turn into another. */
  change: z.boolean().optional(),
  /** Owner-only: try another video model. */
  engine: z.enum(["kling", "wan"]).optional(),
});

/**
 * Image-first mini movie, step 2: animates one approved still into a clip (Kling image-to-video).
 * The first clip of each scene is included with the stills; the browser polls /api/video/[id] and cuts the clips together.
 */
export async function POST(request: Request) {
  const limited = checkLimit(request, "brief");
  if (limited) return limited;
  if (!hasFalKey()) return Response.json({ error: "Video is not set up yet." }, { status: 503 });
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Make the stills first." }, { status: 400 });
  const uid = await currentUserId();
  const owner = await currentUserIsOwner().catch(() => false);
  if (!uid || (!owner && !checkVideoPass(uid, body.data.pass))) return Response.json({ error: "Make the stills first (they include the video)." }, { status: 403 });
  const refused = await chargeFilm(SCENE_SHOOTS, "film", `clip:${body.data.scene}:${body.data.pass}`);
  if (refused) return refused;
  try {
    const { change = false } = body.data;
    const motion = `${body.data.prompt} Fluid, natural, continuous motion at normal speed. ${change ? "In one unbroken take the thing in the first image turns into the thing in the last image, by itself, right where it is, flowing from one end to the other, with no cut, fade or flash." : "The jewelry stays exactly as in the image and only moves naturally with the body."} Photoreal.`;
    const avoid = `${change ? "sudden swap, crossfade, flash, smoke, sparkles" : "morphing jewelry, changing jewelry"}, extra jewelry, warped face, extra fingers, blur, flicker, text, watermark, slow motion, frozen`;
    const id =
      owner && body.data.engine === "wan"
        ? await submitWanClip(body.data.image, motion, avoid)
        : await submitVideo(body.data.image, motion, 5, avoid, body.data.end);
    return Response.json({ id, ticket: filmTicket(uid, id, "again", SCENE_SHOOTS) });
  } catch (err) {
    await refundCredits(SCENE_SHOOTS, "film failed");
    return Response.json({ error: err instanceof Error ? err.message : "Couldn't animate it" }, { status: 502 });
  }
}
