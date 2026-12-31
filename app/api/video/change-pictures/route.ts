import { MAX_NOTE, changeQuestion, plainChanges, readChanges } from "@/lib/change-pictures";
import { currentUserId } from "@/lib/credits";
import { generateJson, hasGeminiKey } from "@/lib/gemini";
import { checkLimit } from "@/lib/limits";
import { z } from "zod";

export const maxDuration = 60;

const Body = z.object({
  note: z.string().trim().min(1).max(MAX_NOTE),
  shots: z.array(z.object({ prompt: z.string().min(1).max(600), seconds: z.number().positive().max(30) })).min(1).max(8),
});

/** POST { note, shots } → { changes }: the scenes one sentence changes, with their new text. Only words: no picture is made and nothing is charged here. */
export async function POST(request: Request) {
  const limited = checkLimit(request, "light");
  if (limited) return limited;
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Say what should change first." }, { status: 400 });
  if (!(await currentUserId())) return Response.json({ error: "Sign in to change your pictures." }, { status: 401 });
  const { note, shots } = body.data;
  const prompts = shots.map((s) => s.prompt);
  try {
    if (!hasGeminiKey()) throw new Error("no key");
    return Response.json({ changes: readChanges(await generateJson([{ text: changeQuestion(note, prompts) }], { temperature: 0 }), note, prompts) });
  } catch (err) {
    console.warn("changing the scenes failed:", err instanceof Error ? err.message : err);
    const changes = plainChanges(note, shots);
    if (changes.length) return Response.json({ changes });
    return Response.json({ error: "The AI is busy. Try again in a minute, or name the scene, like “scene 2: a smaller bag”." }, { status: 503 });
  }
}
