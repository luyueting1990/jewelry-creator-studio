import { checkLimit } from "@/lib/limits";
import { JewelryTypeSchema, listPieces } from "@/lib/brief";
import { generateJson, hasGeminiKey } from "@/lib/gemini";
import { plainMotion, readMotions } from "@/lib/motion-prompt";
import { z } from "zod";

export const maxDuration = 60;

const Body = z.object({
  shots: z.array(z.string().min(1).max(600)).min(1).max(6),
  types: z.array(JewelryTypeSchema).min(1).max(10),
  noModel: z.boolean().optional(),
});

/**
 * POST { shots } → { motions }: how each shot will move, one editable prompt per shot (text only, nothing is filmed or charged).
 * The user reads and changes these next to the stills; filming uses exactly what they leave there.
 */
export async function POST(request: Request) {
  const limited = checkLimit(request, "light");
  if (limited) return limited;
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Write the shots first." }, { status: 400 });
  const { shots, types, noModel } = body.data;
  if (!hasGeminiKey()) return Response.json({ motions: shots.map(plainMotion), demo: true });
  try {
    const json = await generateJson(
      [
        {
          text: `You direct short vertical fashion films. Each shot below already has an approved still picture; write how that picture should MOVE when it is filmed.
Shots, in order:
${shots.map((s, i) => `${i + 1}. ${s}`).join("\n")}
The brand's jewelry: ${listPieces(types.map((type) => ({ type })))}.
For each shot write 2 or 3 short, plain sentences: what ${noModel ? "the jewelry, the light and any hand" : "she (or the hand)"} does from start to end, how the jewelry reacts, and what the camera does. Rules:
- Follow the shot's own action and camera. Do not add people, places or a second action.
- Real, lively, continuous movement at normal speed, like a candid phone video: never a frozen pose, slow motion or a sudden zoom.
- Never describe what the jewelry looks like. Never add a transformation (one thing turning into another) unless the shot itself says one thing turns into another. When it does, say only that it changes by itself, smoothly, right where it is, while whatever holds it stays still until it is finished.
- Write it so a shop owner can read it and change it easily.
Return JSON {"motions": ["shot 1 movement", "shot 2 movement", ...]} with exactly ${shots.length} items.`,
        },
      ],
      { temperature: 0.5 },
    );
    return Response.json({ motions: readMotions(json, shots) });
  } catch (err) {
    // The user can still write the movement themselves, so this never blocks filming.
    console.warn("motion prompts failed:", err instanceof Error ? err.message : err);
    return Response.json({ motions: shots.map(plainMotion) });
  }
}
