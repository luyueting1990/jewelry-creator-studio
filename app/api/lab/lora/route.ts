import { currentUserIsOwner } from "@/lib/credits";
import { shotWithProduct, startProductTraining, trainingStatus } from "@/lib/lora";
import { z } from "zod";

export const maxDuration = 300;

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), photos: z.array(z.string().max(8_000_000)).min(4).max(20) }),
  z.object({ action: z.literal("status"), id: z.string().max(200) }),
  z.object({ action: z.literal("shot"), lora: z.string().url(), prompt: z.string().max(1500) }),
]);

/** Owner-only lab: train a product model on fal and draw shots with it. */
export async function POST(request: Request) {
  if (!(await currentUserIsOwner().catch(() => false))) return Response.json({ error: "Not allowed." }, { status: 403 });
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Bad request." }, { status: 400 });
  try {
    const b = body.data;
    if (b.action === "start") return Response.json({ id: await startProductTraining(b.photos) });
    if (b.action === "status") return Response.json(await trainingStatus(b.id));
    return Response.json({ image: await shotWithProduct(b.lora, b.prompt) });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : "Failed" }, { status: 502 });
  }
}
