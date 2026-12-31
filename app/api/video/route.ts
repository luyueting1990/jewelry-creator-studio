import { checkLimitUnlessOwner } from "@/lib/limits";
import { chargeFilm, currentUserId, refundCredits } from "@/lib/credits";
import { VIDEO_SHOOTS } from "@/lib/packs";
import { checkFramePass, filmTicket, framePass, hashImage } from "@/lib/pass";
import { BriefSchema, hasVideoReference } from "@/lib/brief";
import { hasFalKey, submitVideo } from "@/lib/fal";
import { makeGeminiVideo } from "@/lib/gemini-video";
import { hasGeminiKey } from "@/lib/gemini";
import { MOTIONS, cameraLine } from "@/lib/motion";
import { directVideo } from "@/lib/director";
import { dataUrlToPart } from "@/lib/gemini";
import { z } from "zod";

// Gemini video is made inside this request, so allow up to 5 minutes.
export const maxDuration = 300;

const Body = z.object({
  image: z.string().startsWith("data:image/").max(4_000_000),
  brief: BriefSchema,
  storyline: z.string().max(1000).optional(),
  revision: z.string().max(300).optional(),
  motion: z.string().max(20).optional(),
  pass: z.string().max(100).optional(),
  plan: z.object({ concept: z.string().max(300), shots: z.array(z.object({ prompt: z.string().max(800), seconds: z.number().min(1).max(10) })).min(1).max(5) }).optional(),
  angle: z.string().max(20).optional(),
  seconds: z.union([z.literal(5), z.literal(8)]).optional(),
  move: z.string().max(20).optional(),
});

/** POST { image, brief, storyline?, revision? } → { id } of a 5-second video job. */
export async function POST(request: Request) {
  const limited = await checkLimitUnlessOwner(request, "video");
  if (limited) return limited;
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Pick a shot to animate first." }, { status: 400 });
  if (!hasFalKey() && !hasGeminiKey()) return Response.json({ id: `demo-${Date.now()}`, demo: true });

  // Every video costs the same, revisions too, because all of it is filmed again. Only a frame that was paid in video mode includes its first video.
  const uid = await currentUserId();
  const imageHash = hashImage(body.data.image);
  const paid = Boolean(uid && checkFramePass(uid, imageHash, body.data.pass));
  const refused = await chargeFilm(VIDEO_SHOOTS, body.data.revision ? "revision" : "film", paid && !body.data.revision ? `frame:${body.data.pass}` : undefined);
  if (refused) return refused;
  const pass = uid ? framePass(uid, imageHash) : undefined;

  const { brief, storyline, revision } = body.data;
  const secs = body.data.seconds ?? 5;
  const picked = MOTIONS.find((m) => m.id === body.data.motion && m.prompt);
  const plan = body.data.plan
    ? { ...body.data.plan, script: body.data.plan.shots.map((x, i) => `Shot ${i + 1} (${x.seconds}s): ${x.prompt}`).join(" Cut to ") }
    : body.data.motion === "director"
      ? await directVideo({ brief, wearing: "the jewelry in this photo", noModel: false, seconds: secs, storyline, revision, photos: [dataUrlToPart(body.data.image)] }).catch(() => null)
      : null;
  const fromRef = hasVideoReference(brief) ? `Copy the reference's camera movement, action and pacing: ${brief.camera}.` : "";
  const motion = plan?.script ? { prompt: `Follow this shot script exactly, with hard cuts between shots: ${plan.script}` } : (picked ?? (fromRef ? { prompt: fromRef } : undefined));
  const prompt = [
    motion
      ? `A creative ${secs}-second jewelry video made from this photo. Motion: ${motion.prompt}`
      : `A ${secs}-second jewelry video made from this photo. Camera and pacing: ${brief.camera === "static" ? "slow, gentle push-in" : brief.camera}.`,
    cameraLine(body.data.angle, body.data.move),
    storyline ? `What happens: ${storyline}.` : "",
    `Lighting: ${brief.lighting}. Mood: ${brief.mood}.`,
    "Keep every piece of jewelry exactly as in the photo: same shape, color, size and details. Natural, elegant motion; the jewelry catches the light.",
    revision ? `Change requested by the user: ${revision}.` : "",
  ]
    .filter(Boolean)
    .join(" ");

  try {
    const id = hasFalKey() ? await submitVideo(body.data.image, prompt, secs) : `g-${await makeGeminiVideo(body.data.image, prompt)}`;
    return Response.json({ id, demo: false, pass, concept: plan?.concept, ticket: uid ? filmTicket(uid, id, "again", VIDEO_SHOOTS) : undefined });
  } catch (err) {
    await refundCredits(VIDEO_SHOOTS, "video failed");
    return Response.json({ error: err instanceof Error ? err.message : "Couldn't start the video" }, { status: 502 });
  }
}
