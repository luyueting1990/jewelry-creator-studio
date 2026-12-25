import { currentUserIsOwner } from "@/lib/credits";
import { newModelCloseUp } from "@/lib/restyle";
import { z } from "zod";

export const maxDuration = 300;
const Body = z.object({ photo: z.string().startsWith("data:image/").max(8_000_000), look: z.string().max(600) });

/** Owner-only lab: keep only the real earring, redraw the rest as a new model (about $0.07). */
export async function POST(request: Request) {
  if (!(await currentUserIsOwner().catch(() => false))) return Response.json({ error: "Not allowed." }, { status: 403 });
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Send photo and look." }, { status: 400 });
  const m = /^data:([^;]+);base64,(.+)$/.exec(body.data.photo);
  if (!m) return Response.json({ error: "Bad photo." }, { status: 400 });
  try {
    return Response.json({ image: await newModelCloseUp({ mime_type: m[1], data: m[2] }, body.data.look) });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : "Failed" }, { status: 502 });
  }
}
