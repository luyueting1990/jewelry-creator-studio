import { checkLimit } from "@/lib/limits";
import { JewelryTypeSchema, listPieces } from "@/lib/brief";
import { VIDEO_MODEL, fileToPart, generateJson, hasGeminiKey } from "@/lib/gemini";
import { z } from "zod";

export const maxDuration = 120;

const MAX_BYTES = 4_500_000; // Vercel request limit; the browser shrinks bigger videos first

const Line = z.object({ start: z.coerce.number().min(0), end: z.coerce.number().positive(), action: z.string().min(2) });
const Plans = z.object({ shotForShot: z.array(Line).min(1), hook: z.array(Line).min(1) });

/** Turns lines into the editable prompt text: one "0–1.5s: action" line per shot. */
function toPrompt(lines: z.infer<typeof Line>[]): string {
  return lines
    .slice(0, 6)
    .filter((l) => l.end > l.start && l.start < 10)
    .map((l) => `${t(l.start)}–${t(Math.min(l.end, 10))}s: ${l.action.trim().slice(0, 160)}`)
    .join("\n");
}

const OPTION_LABELS = {
  shotForShot: { id: "shotForShot", label: "Shot for shot", hint: "Every beat of the Reel, in order" },
  hook: { id: "hook", label: "Short hook", hint: "The opening trick, the reveal, a move, a close-up" },
} as const;

/** "1.5" stays "1.5", "3.0" becomes "3". */
const t = (n: number) => String(Math.round(n * 10) / 10);

/**
 * POST (form: reference video, types, noModel, modelDescription) → { options: [{ id, label, hint, prompt }] }:
 * the uploaded Reel read into prompt options the user picks from and edits, one line per shot ("0–1.5s: action").
 * Nothing is generated or charged here; the user edits the prompt and the video is made from their version.
 */
export async function POST(request: Request) {
  const limited = checkLimit(request, "brief");
  if (limited) return limited;
  const form = await request.formData();
  const reference = form.get("reference");
  if (!(reference instanceof File) || !reference.type.startsWith("video/")) {
    return Response.json({ error: "Upload the Reel as a video file first." }, { status: 400 });
  }
  if (reference.size > MAX_BYTES) return Response.json({ error: "The Reel is too big to upload. Remove it and add it again so the app can shrink it." }, { status: 413 });
  const types = z.array(JewelryTypeSchema).min(1).max(10).catch(["earring"]).parse(JSON.parse(String(form.get("types") ?? "[]")));
  const noModel = form.get("noModel") === "1";
  const model = String(form.get("modelDescription") ?? "").trim().slice(0, 500);
  const pieces = listPieces(types.map((type) => ({ type })));
  const one = types.length === 1 ? types[0] : "jewelry";

  if (!hasGeminiKey()) {
    // Demo only (no AI key): a neutral placeholder, never one user's Reel.
    const hook = `0–2s: Opening shot of the ${one}.\n2–5s: ${noModel ? `The ${one} in the scene, light moving across it.` : `The model wears the ${one} and moves.`}\n5–8s: Ends on a close-up of the ${one}.`;
    return Response.json({ options: [{ ...OPTION_LABELS.hook, prompt: hook }], demo: true });
  }

  try {
    const raw = await generateJson(
      [
        await fileToPart(reference),
        {
          text: `Watch this whole Reel carefully, frame by frame, with its real timestamps.
Step 1 (for yourself): note exactly what is on screen in each beat and when each cut lands: what is in frame, what a hand does, who appears, what they do (turn, flip hair, walk), the camera move, and how the video ENDS (for example a close-up). Describe only what you actually see. Do not assume a format, do not add beats that are not there, do not merge or skip beats.
Step 2: rewrite those same beats for a jewelry brand, keeping the timing, order, cuts and camera exactly. The item the Reel features becomes the brand's ${pieces}; call it "the ${one}" and never describe how it looks. ${noModel ? "There is no person: keep hands only if the Reel has them." : `The person in the Reel becomes the brand's model${model ? ` (${model})` : ""}; she wears the ${one} whenever she is on screen.`}
Write TWO plans for an 8-second Reel (cap at 10 seconds), each one line per shot with real start and end seconds:
- "shotForShot": the Reel's beats as they are, at most 6 lines.
- "hook": a short version for selling the ${one}, 3 or 4 lines: keep the Reel's opening trick and its first reveal, then one moment where she moves so the ${one} swings or catches the light, and end on a close-up of the ${one}${noModel ? "" : " on her"}.
Say whose hand it is whenever a hand appears. Each action is one short sentence under 110 characters. Start an action with "Hard cut:" when the shot begins with a hard cut.
Return JSON {"shotForShot": [{"start": 0, "end": 1.5, "action": "A hand holds the ${one} up to the camera."}], "hook": [ ...same shape ]}.`,
        },
      ],
      { model: VIDEO_MODEL, temperature: 0.1 },
    );
    const plans = Plans.parse(raw);
    const options = [
      { ...OPTION_LABELS.shotForShot, prompt: toPrompt(plans.shotForShot) },
      { ...OPTION_LABELS.hook, prompt: toPrompt(plans.hook) },
    ].filter((o) => o.prompt);
    if (!options.length) throw new Error("No shots found in the Reel.");
    return Response.json({ options });
  } catch (err) {
    return Response.json({ error: `Couldn't read the Reel: ${err instanceof Error ? err.message : "unknown error"}` }, { status: 502 });
  }
}

