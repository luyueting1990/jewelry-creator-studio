import { currentUserId } from "@/lib/credits";
import { VIDEO_MODEL, dataUrlToPart, generateJson, hasGeminiKey } from "@/lib/gemini";
import { checkLimit } from "@/lib/limits";
import { FilmShot } from "@/lib/one-run";
import { partLabel } from "@/lib/which-part";
import { z } from "zod";

export const maxDuration = 60;

const Body = z.object({
  note: z.string().min(1).max(200),
  shots: z.array(FilmShot).min(1).max(6),
  /** One small picture per scene, taken from the finished video. */
  frames: z.array(z.string().startsWith("data:image/").max(300_000)).max(6),
  /** The scenes the user already named or tapped, from 0. */
  parts: z.array(z.number().int().min(0).max(5)).max(6),
});

const Answer = z.object({ scenes: z.array(z.coerce.number().int()).catch([]), picture: z.array(z.coerce.number().int()).catch([]) });

/**
 * POST → { parts, picture }: which scenes a revision is about, and which of those need a new starting picture because the
 * problem is already visible in their first moment. Free text help before anything is filmed or charged.
 */
export async function POST(request: Request) {
  const limited = checkLimit(request, "light");
  if (limited) return limited;
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Say what should change first." }, { status: 400 });
  const { note, shots, frames, parts } = body.data;
  const all = shots.map((_, i) => i);
  const named = parts.filter((i) => i < shots.length);
  if (!hasGeminiKey() || !(await currentUserId())) return Response.json({ parts: named.length ? named : all, picture: [] });
  try {
    const json = await generateJson(
      [
        ...frames.flatMap((f, i) => [{ text: `${partLabel(i, shots)}, its first moment:` }, dataUrlToPart(f)]),
        {
          text: `A shop owner watched their ${shots.length}-scene video and wants a change. The scenes:
${shots.map((s, i) => `${partLabel(i, shots)}: ${s.prompt} Movement: ${s.motion}`).join("\n")}
What they wrote: "${note}"
${named.length ? `They already said it is about scene ${named.map((i) => i + 1).join(" and ")}. Return exactly those scenes.` : "Find the fewest scenes that must be filmed again to make this change. Everything else will stay exactly as it is, so leave out every scene that is already fine. Only when the change is really about the whole video, return all of them."}
Then decide which of those scenes also need a new starting picture: the ones where what they want changed is already visible in the first moment (what is in the picture, sizes, a hand, clothes, light, the place), not only in how it moves.
Return JSON {"scenes": [2], "picture": [2]} with scene numbers from 1 to ${shots.length}; "picture" is [] when only the movement is wrong.`,
        },
      ],
      { model: VIDEO_MODEL, temperature: 0 },
    );
    const answer = Answer.parse(json);
    const ok = (list: number[]) => [...new Set(list.map((x) => x - 1))].filter((i) => i >= 0 && i < shots.length).sort((a, b) => a - b);
    const found = named.length ? named : ok(answer.scenes);
    const chosen = found.length ? found : all;
    return Response.json({ parts: chosen, picture: ok(answer.picture).filter((i) => chosen.includes(i)) });
  } catch (err) {
    console.warn("finding the part failed:", err instanceof Error ? err.message : err);
    return Response.json({ parts: named.length ? named : all, picture: [] });
  }
}
