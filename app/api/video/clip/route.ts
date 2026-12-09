import { checkLimit } from "@/lib/limits";
import { currentUserId } from "@/lib/credits";
import { hasFalKey, submitVideo } from "@/lib/fal";
import { checkShootPass } from "@/lib/pass";
import { z } from "zod";

export const maxDuration = 60;

const Body = z.object({
  image: z.string().startsWith("data:image/").max(4_000_000),
  prompt: z.string().min(1).max(600),
  pass: z.string().max(200),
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
  if (!uid || !checkShootPass(uid, body.data.pass)) return Response.json({ error: "Make the stills first (they include the video)." }, { status: 403 });
  try {
    const id = await submitVideo(
      body.data.image,
      `${body.data.prompt} Fluid, natural, continuous motion like a real fashion film; the camera moves with intent. The earrings stay exactly as in the image, only swinging naturally with her movement. Photoreal.`,
      5,
      "morphing jewelry, changing earrings, extra jewelry, warped face, extra fingers, blur, flicker, text, watermark, slow motion, frozen",
    );
    return Response.json({ id });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : "Couldn't animate it" }, { status: 502 });
  }
}
