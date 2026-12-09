import { checkLimit } from "@/lib/limits";
import { chargeCredits, refundCredits } from "@/lib/credits";
import { BriefSchema } from "@/lib/brief";
import { hasFalKey, submitVideo } from "@/lib/fal";
import { makeGeminiVideo } from "@/lib/gemini-video";
import { hasGeminiKey } from "@/lib/gemini";
import { MOTIONS } from "@/lib/motion";
import { z } from "zod";

// Gemini video is made inside this request, so allow up to 5 minutes.
export const maxDuration = 300;

const Body = z.object({
  image: z.string().startsWith("data:image/").max(4_000_000),
  brief: BriefSchema,
  storyline: z.string().max(1000).optional(),
  revision: z.string().max(300).optional(),
  motion: z.string().max(20).optional(),
  again: z.boolean().optional(),
});

/** POST { image, brief, storyline?, revision? } → { id } of a 5-second video job. */
export async function POST(request: Request) {
  const limited = checkLimit(request, "video");
  if (limited) return limited;
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Pick a shot to animate first." }, { status: 400 });
  if (!hasFalKey() && !hasGeminiKey()) return Response.json({ id: `demo-${Date.now()}`, demo: true });

  // The first video from a shot costs 1 credit; revisions are included (3, limited in the app).
  const charged = !body.data.revision && !body.data.again;
  if (charged) {
    const refused = await chargeCredits(1, "video");
    if (refused) return refused;
  }

  const { brief, storyline, revision } = body.data;
  const motion = MOTIONS.find((m) => m.id === body.data.motion);
  const prompt = [
    motion
      ? `A creative 5-second jewelry video made from this photo. Motion: ${motion.prompt}`
      : `A 5-second jewelry video made from this photo. Camera and pacing: ${brief.camera === "static" ? "slow, gentle push-in" : brief.camera}.`,
    storyline ? `What happens: ${storyline}.` : "",
    `Lighting: ${brief.lighting}. Mood: ${brief.mood}.`,
    "Keep every piece of jewelry exactly as in the photo: same shape, color, size and details. Natural, elegant motion; the jewelry catches the light.",
    revision ? `Change requested by the user: ${revision}.` : "",
  ]
    .filter(Boolean)
    .join(" ");

  try {
    if (hasFalKey()) return Response.json({ id: await submitVideo(body.data.image, prompt), demo: false });
    return Response.json({ id: `g-${await makeGeminiVideo(body.data.image, prompt)}`, demo: false });
  } catch (err) {
    if (charged) await refundCredits(1, "video failed");
    return Response.json({ error: err instanceof Error ? err.message : "Couldn't start the video" }, { status: 502 });
  }
}
