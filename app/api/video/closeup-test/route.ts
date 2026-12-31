import { currentUserIsOwner } from "@/lib/credits";
import { closeUpFromWornPhoto } from "@/lib/closeup";
import { JewelryTypeSchema } from "@/lib/brief";
import { z } from "zod";

export const maxDuration = 120;

const Body = z.object({ photo: z.string().startsWith("data:image/").max(8_000_000), scene: z.string().max(1500), type: JewelryTypeSchema.default("earring") });

/** Owner-only: try the masked close-up on one worn product photo (one EVF-SAM mask + one Flux Fill on fal). */
export async function POST(request: Request) {
  if (!(await currentUserIsOwner().catch(() => false))) return Response.json({ error: "Not allowed." }, { status: 403 });
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Send photo and scene." }, { status: 400 });
  const m = /^data:([^;]+);base64,(.+)$/.exec(body.data.photo);
  if (!m) return Response.json({ error: "Bad photo." }, { status: 400 });
  try {
    return Response.json({ image: await closeUpFromWornPhoto({ mime_type: m[1], data: m[2] }, body.data.scene, body.data.type) });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : "Close-up failed" }, { status: 502 });
  }
}
