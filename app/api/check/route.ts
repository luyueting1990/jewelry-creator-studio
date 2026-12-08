import { checkLimit } from "@/lib/limits";
import { checkScale, type Box } from "@/lib/scale-check";
import { dataUrlToPart, generateJson, hasGeminiKey } from "@/lib/gemini";
import { z } from "zod";

export const maxDuration = 30;

const BoxSchema = z.tuple([z.number(), z.number(), z.number(), z.number()]);
const Detection = z.object({ earring: BoxSchema.nullable(), ear: BoxSchema.nullable() });

const PROMPT = `Find the earring the model is wearing and the ear it hangs from (the most visible one).
Return JSON: {"earring": [ymin, xmin, ymax, xmax] or null, "ear": [ymin, xmin, ymax, xmax] or null}.
Coordinates are integers normalized to 0-1000. The ear box covers the outer ear from the top of the helix to the bottom of the lobe, not the earring.`;

/** POST { image: data URL, lengthMm } → scale result, or { skipped } when it can't be measured. */
export async function POST(request: Request) {
  const limited = checkLimit(request, "light");
  if (limited) return limited;
  const body = z
    .object({ image: z.string().startsWith("data:image/"), lengthMm: z.number().positive().max(300) })
    .safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Send a shot and the earring length." }, { status: 400 });
  if (!hasGeminiKey()) return Response.json({ skipped: "demo" });

  try {
    const found = Detection.parse(await generateJson([{ text: PROMPT }, dataUrlToPart(body.data.image)]));
    if (!found.earring || !found.ear) return Response.json({ skipped: "Ear or earring not visible" });
    const result = checkScale(found.earring as Box, found.ear as Box, body.data.lengthMm);
    return Response.json(result ?? { skipped: "Couldn't measure" });
  } catch (err) {
    return Response.json({ skipped: err instanceof Error ? err.message : "Check failed" });
  }
}
