import { checkLimit } from "@/lib/limits";
import { BriefSchema } from "@/lib/brief";
import { dataUrlToPart, generateJson, hasGeminiKey, type Part } from "@/lib/gemini";
import { z } from "zod";

export const maxDuration = 30;

const DEMO_IDEAS = ["Warmer golden-hour light", "Closer crop on the jewelry", "Softer, blurrier background", "More sparkle on the metal"];

const PROMPT = `You are a jewelry art director reviewing one generated photo against its shot brief.
Suggest 4 short revision ideas (3-7 words each, plain words a non-photographer understands) that would make it better for a jewelry brand's Instagram.
Focus on light, crop, pose, background and how well the jewelry shows. Never suggest changing the jewelry's design.
Return JSON: {"ideas": ["...", "...", "...", "..."]}`;

/** POST { image?: data URL, brief } → { ideas: string[] } */
export async function POST(request: Request) {
  const limited = checkLimit(request, "light");
  if (limited) return limited;
  const body = z
    .object({ image: z.string().startsWith("data:image/").nullable().optional(), brief: BriefSchema })
    .safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Send the shot and its brief." }, { status: 400 });
  if (!hasGeminiKey() || !body.data.image) return Response.json({ ideas: DEMO_IDEAS, demo: true });

  const parts: Part[] = [{ text: `${PROMPT}\nBrief: ${JSON.stringify(body.data.brief)}` }, dataUrlToPart(body.data.image)];
  try {
    const { ideas } = z.object({ ideas: z.array(z.string()).min(1).max(6) }).parse(await generateJson(parts));
    return Response.json({ ideas: ideas.slice(0, 4), demo: false });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : "Couldn't get ideas" }, { status: 502 });
  }
}
