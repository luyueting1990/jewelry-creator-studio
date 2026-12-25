import { currentUserIsOwner } from "@/lib/credits";
import { tryOnNewModel } from "@/lib/tryon";
import { z } from "zod";

export const maxDuration = 300;

const Body = z.object({ photo: z.string().startsWith("data:image/").max(8_000_000), model: z.string().max(600), reuseModel: z.string().startsWith("data:image/").max(8_000_000).optional() });

/** Owner-only test: put the real earring from a worn product photo onto a new AI model (about $0.20 on fal). */
export async function POST(request: Request) {
  if (!(await currentUserIsOwner().catch(() => false))) return Response.json({ error: "Not allowed." }, { status: 403 });
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Send photo and model." }, { status: 400 });
  const m = /^data:([^;]+);base64,(.+)$/.exec(body.data.photo);
  if (!m) return Response.json({ error: "Bad photo." }, { status: 400 });
  try {
    return Response.json(await tryOnNewModel({ mime_type: m[1], data: m[2] }, body.data.model, body.data.reuseModel));
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : "Try-on failed" }, { status: 502 });
  }
}
