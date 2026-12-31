import { checkLimit } from "@/lib/limits";
import { JewelryTypeSchema } from "@/lib/brief";
import { chargeFilm, currentUserId, currentUserIsOwner, refundCredits } from "@/lib/credits";
import { hasFalKey, submitFilm } from "@/lib/fal";
import { FilmShot, filmPrompt, filmTimes, picturesPerShot } from "@/lib/one-run";
import { WORN } from "@/lib/worn";
import { VIDEO_SHOOTS, refilmShoots } from "@/lib/packs";
import { checkRetryPass, checkVideoPass, filmTicket } from "@/lib/pass";
import { z } from "zod";

export const maxDuration = 60;

const Picture = z.string().startsWith("data:image/").max(900_000);
const Body = z.object({
  /** The pictures the shots start from, in order: one per shot, three for a shot with a transformation. */
  stills: z.array(Picture).min(1).max(18),
  products: z.array(Picture).max(4),
  shots: z.array(FilmShot).min(1).max(6),
  types: z.array(JewelryTypeSchema).min(1).max(10),
  noModel: z.boolean().optional(),
  steady: z.boolean().optional(),
  fixes: z.array(z.string().max(300)).max(8).optional(),
  /** A moment of the finished video, when only some of its scenes are filmed again. */
  match: Picture.optional(),
  pass: z.string().max(200),
  /** The user asked for a change, so it is paid for on its own. */
  revise: z.boolean().optional(),
  /** Only these scenes are filmed again and the rest of the video stays: 1 shoot a scene. Left out, it is the whole video. */
  part: z.boolean().optional(),
  /** The app's own second try after its check found a problem: free, once per film. */
  retry: z.object({ id: z.string().max(100), pass: z.string().max(200) }).optional(),
});

/**
 * Films the whole Reel, or only the scenes being revised, in one go from the approved stills. The first film is included
 * with the stills; a revision costs 1 shoot a scene, or the price of a new video when all of it is filmed again. The browser polls /api/video/[id].
 */
export async function POST(request: Request) {
  const limited = checkLimit(request, "brief");
  if (limited) return limited;
  if (!hasFalKey()) return Response.json({ error: "Video is not set up yet." }, { status: 503 });
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success || body.data.stills.length !== picturesPerShot(body.data.shots).reduce((a, b) => a + b, 0)) return Response.json({ error: "Make the stills first." }, { status: 400 });
  const { stills, products, shots, types, noModel = false, steady = false, fixes = [], match, pass, revise = false, part = false, retry } = body.data;
  const uid = await currentUserId();
  const owner = await currentUserIsOwner().catch(() => false);
  // A revision is paid for on its own; everything else needs the receipt from the pictures.
  if (!uid || (!owner && !revise && !checkVideoPass(uid, pass))) return Response.json({ error: "Make the stills first (they include the video)." }, { status: 403 });
  const again = Boolean(retry && checkRetryPass(uid, retry.id, retry.pass));
  const price = revise || again ? refilmShoots(shots.length, !part) : VIDEO_SHOOTS;
  const refused = await chargeFilm(price, revise && !again ? "revision" : "film", again ? `retry:${retry!.id}` : revise ? undefined : `film:${pass}`);
  if (refused) return refused;
  try {
    const jewelry = types.map((t) => (noModel ? `the ${t}` : WORN[t] ?? `the ${t}`)).join("; ");
    const id = await submitFilm(filmPrompt({ shots, jewelry, noModel, products: products.length, steady, fixes, match: Boolean(match) }), [...stills, ...products, ...(match ? [match] : [])], filmTimes(shots).total);
    return Response.json({ id, ticket: filmTicket(uid, id, again ? "again" : "first", again ? 0 : price) });
  } catch (err) {
    if (!again) await refundCredits(price, "film failed");
    return Response.json({ error: err instanceof Error ? err.message : "Couldn't film it" }, { status: 502 });
  }
}
