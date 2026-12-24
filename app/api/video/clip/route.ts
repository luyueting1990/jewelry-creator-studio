import { checkLimit } from "@/lib/limits";
import { currentUserId, currentUserIsOwner } from "@/lib/credits";
import { hasFalKey, submitVideo, submitWanClip } from "@/lib/fal";
import { checkShootPass } from "@/lib/pass";
import { z } from "zod";

export const maxDuration = 60;

const Body = z.object({
  image: z.string().startsWith("data:image/").max(2_000_000),
  /** Optional approved end frame: the clip moves from image to end, so faces stay known. */
  end: z.string().startsWith("data:image/").max(2_000_000).optional(),
  prompt: z.string().min(1).max(600),
  pass: z.string().max(200),
  /** Owner-only: try another video model. */
  engine: z.enum(["kling", "wan"]).optional(),
});

/**
 * Image-first mini movie, step 2: animates one approved still into a clip (Kling image-to-video).
 * Free with the pass from the stills; the browser polls /api/video/[id] and cuts the clips together.
 */
export async function POST(request: Request) {
  const limited = checkLimit(request, "brief");
  if (limited) return limited;
  if (!hasFalKey()) return Response.json({ error: "Video is not set up yet." }, { status: 503 });
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Make the stills first." }, { status: 400 });
  const uid = await currentUserId();
  const owner = await currentUserIsOwner().catch(() => false);
  if (!uid || (!owner && !checkShootPass(uid, body.data.pass))) return Response.json({ error: "Make the stills first (they include the video)." }, { status: 403 });
  try {
    // Close-ups warp when the head turns fast: keep them gentle unless the shot itself asks for more.
    const closeUp = /close[- ]?up|macro|on her ear|ear fills|fill(s)? the frame/i.test(body.data.prompt);
    const gentle = closeUp && !/fast|quick|snap|whip|spin|flip/i.test(body.data.prompt)
      ? " Gentle and slow: small head movement, the camera nearly still or drifting slightly; no fast turns."
      : " Fluid, natural, continuous motion like a real fashion film; the camera moves with intent.";
    const motion = `${body.data.prompt}${gentle} The earrings stay exactly as in the image, only swinging naturally with her movement. Photoreal.`;
    const avoid = "morphing jewelry, changing earrings, extra jewelry, warped face, extra fingers, blur, flicker, text, watermark, slow motion, frozen";
    const id =
      owner && body.data.engine === "wan"
        ? await submitWanClip(body.data.image, motion, avoid)
        : await submitVideo(body.data.image, motion, 5, avoid, body.data.end);
    return Response.json({ id });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : "Couldn't animate it" }, { status: 502 });
  }
}
