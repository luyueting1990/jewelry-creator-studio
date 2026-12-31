import { currentUserId, currentUserIsOwner, refundFilm } from "@/lib/credits";
import { hasFalKey, videoStatus } from "@/lib/fal";
import { checkLimit } from "@/lib/limits";
import { checkFilmTicket } from "@/lib/pass";
import { z } from "zod";

const Body = z.object({ id: z.string().regex(/^[\w-]{8,100}$/), ticket: z.string().max(200) });

/** POST { id, ticket }: gives the shoots back when a film the user paid for really failed. The film service decides, not the browser. */
export async function POST(request: Request) {
  const limited = checkLimit(request, "light");
  if (limited) return limited;
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success || !hasFalKey()) return Response.json({ error: "Unknown film" }, { status: 400 });
  const uid = await currentUserId();
  const paid = uid ? checkFilmTicket(uid, body.data.id, body.data.ticket) : null;
  if (!uid || !paid) return Response.json({ error: "Unknown film" }, { status: 403 });
  const status = await videoStatus(body.data.id).catch(() => null);
  if (status?.status !== "failed" || !paid.back) return Response.json({ refunded: false });
  if (!(await currentUserIsOwner())) await refundFilm(uid, body.data.id, paid.back);
  return Response.json({ refunded: true });
}
