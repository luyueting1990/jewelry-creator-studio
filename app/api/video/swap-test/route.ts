import { currentUserIsOwner } from "@/lib/credits";
import { JewelryTypeSchema } from "@/lib/brief";
import { swapRealPiece } from "@/lib/swap";
import { z } from "zod";

export const maxDuration = 60;

const Body = z.object({
  image: z.string().startsWith("data:image/").max(6_000_000),
  product: z.string().startsWith("data:image/").max(6_000_000),
  type: JewelryTypeSchema,
  prompt: z.string().max(200).optional(),
});

/** Owner-only: try the real-piece swap on an existing still (fractions of a cent, no new picture is made). */
export async function POST(request: Request) {
  if (!(await currentUserIsOwner().catch(() => false))) return Response.json({ error: "Not allowed." }, { status: 403 });
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Send image, product and type." }, { status: 400 });
  const m = /^data:([^;]+);base64,(.+)$/.exec(body.data.product);
  if (!m) return Response.json({ error: "Bad product image." }, { status: 400 });
  try {
    return Response.json(await swapRealPiece(body.data.image, { mime_type: m[1], data: m[2] }, body.data.type, body.data.prompt));
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : "Swap failed" }, { status: 502 });
  }
}
