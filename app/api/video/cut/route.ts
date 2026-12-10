import { checkLimit } from "@/lib/limits";
import { currentUserId } from "@/lib/credits";
import { hasFalKey, submitCut } from "@/lib/fal";
import { checkShootPass } from "@/lib/pass";
import { z } from "zod";

export const maxDuration = 90;

const Body = z.object({
  urls: z.array(z.string().url().startsWith("https://")).min(1).max(6),
  seconds: z.array(z.number().min(1).max(5)).min(1).max(6),
  pass: z.string().max(200),
});

/** Image-first mini movie, step 3: cuts the animated shots into one Reel on fal (free with the pass). */
export async function POST(request: Request) {
  const limited = checkLimit(request, "brief");
  if (limited) return limited;
  if (!hasFalKey()) return Response.json({ error: "Video is not set up yet." }, { status: 503 });
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Nothing to cut yet." }, { status: 400 });
  const uid = await currentUserId();
  if (!uid || !checkShootPass(uid, body.data.pass)) return Response.json({ error: "Make the stills first." }, { status: 403 });
  if (!body.data.urls.every((u) => new URL(u).hostname.endsWith("fal.media"))) return Response.json({ error: "Unknown clip." }, { status: 400 });
  try {
    return Response.json({ id: await submitCut(body.data.urls, body.data.seconds) });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : "Couldn't cut the video" }, { status: 502 });
  }
}
