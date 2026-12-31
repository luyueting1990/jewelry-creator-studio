import { checkLimit } from "@/lib/limits";
import { JewelryTypeSchema } from "@/lib/brief";
import { currentUserId, currentUserIsOwner } from "@/lib/credits";
import { hasFalKey, submitFilm } from "@/lib/fal";
import { FilmShot, filmPrompt, filmTimes } from "@/lib/one-run";
import { WORN } from "@/lib/worn";
import { checkShootPass } from "@/lib/pass";
import { z } from "zod";

export const maxDuration = 60;

const Picture = z.string().startsWith("data:image/").max(900_000);
const Body = z.object({
  /** One approved still per shot, in order. */
  stills: z.array(Picture).min(1).max(6),
  products: z.array(Picture).max(4),
  shots: z.array(FilmShot).min(1).max(6),
  types: z.array(JewelryTypeSchema).min(1).max(10),
  noModel: z.boolean().optional(),
  steady: z.boolean().optional(),
  fixes: z.array(z.string().max(300)).max(8).optional(),
  pass: z.string().max(200),
});

/** Films the whole Reel in one go from the approved stills. Free with the pass from the stills; the browser polls /api/video/[id]. */
export async function POST(request: Request) {
  const limited = checkLimit(request, "brief");
  if (limited) return limited;
  if (!hasFalKey()) return Response.json({ error: "Video is not set up yet." }, { status: 503 });
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success || body.data.stills.length !== body.data.shots.length) return Response.json({ error: "Make the stills first." }, { status: 400 });
  const { stills, products, shots, types, noModel = false, steady = false, fixes = [], pass } = body.data;
  const uid = await currentUserId();
  const owner = await currentUserIsOwner().catch(() => false);
  if (!uid || (!owner && !checkShootPass(uid, pass))) return Response.json({ error: "Make the stills first (they include the video)." }, { status: 403 });
  try {
    const jewelry = types.map((t) => (noModel ? `the ${t}` : WORN[t] ?? `the ${t}`)).join("; ");
    const id = await submitFilm(filmPrompt({ shots, jewelry, noModel, products: products.length, steady, fixes }), [...stills, ...products], filmTimes(shots).total);
    return Response.json({ id });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : "Couldn't film it" }, { status: 502 });
  }
}
