import { checkLimit } from "@/lib/limits";
import { BriefSchema, JewelryTypeSchema, listPieces } from "@/lib/brief";
import { directVideo } from "@/lib/director";
import { dataUrlToPart, hasGeminiKey } from "@/lib/gemini";
import { z } from "zod";

export const maxDuration = 60;

const Body = z.object({
  brief: BriefSchema,
  types: z.array(JewelryTypeSchema).min(1).max(10),
  noModel: z.boolean().optional(),
  seconds: z.union([z.literal(5), z.literal(8)]).optional(),
  storyline: z.string().max(1000).optional(),
  revision: z.string().max(300).optional(),
  image: z.string().startsWith("data:image/").max(4_000_000).optional(),
  model: z.string().max(500).optional(),
});

/** POST → { concept, shots }: the free, editable plan for a mini movie (text only, nothing is filmed). */
export async function POST(request: Request) {
  const limited = checkLimit(request, "brief");
  if (limited) return limited;
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Create the shot brief first." }, { status: 400 });
  const { brief, types, noModel, seconds = 8, storyline, revision, image, model } = body.data;
  if (!hasGeminiKey()) {
    return Response.json({
      concept: "Demo idea",
      shots: [
        { prompt: "Extreme macro of the jewelry catching a sweep of light.", seconds: 3 },
        { prompt: "Wide-angle close: the model turns to camera and touches her hair.", seconds: 3 },
        { prompt: "Low angle: she walks past, glancing back, the jewelry swinging.", seconds: 2 },
      ],
    });
  }
  try {
    const plan = await directVideo({
      brief,
      wearing: listPieces(types.map((type) => ({ type }))),
      noModel: Boolean(noModel),
      seconds,
      storyline,
      revision,
      photos: image ? [dataUrlToPart(image)] : undefined,
      model,
    });
    return Response.json({ concept: plan.concept, shots: plan.shots });
  } catch (err) {
    return Response.json({ error: `Couldn't plan it: ${err instanceof Error ? err.message : "unknown error"}` }, { status: 502 });
  }
}
