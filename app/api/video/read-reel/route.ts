import { checkLimit } from "@/lib/limits";
import { JewelryTypeSchema, listPieces } from "@/lib/brief";
import { VIDEO_MODEL, fileToPart, generateJson, hasGeminiKey, videoFps, type Part } from "@/lib/gemini";
import { keepPiece, Measured, Plans, checkQuestion, readQuestion, snap, toPrompt } from "@/lib/reel-reading";
import { z } from "zod";

export const maxDuration = 180;

const MAX_BYTES = 4_500_000; // Vercel request limit; the browser shrinks bigger videos first

const OPTION_LABELS = {
  shotForShot: { id: "shotForShot", label: "Shot for shot", hint: "Every beat of the Reel, in order" },
  hook: { id: "hook", label: "Short hook", hint: "The opening trick, the reveal, a move, a close-up" },
} as const;

function readJson(form: FormData, key: string): unknown {
  try {
    return JSON.parse(String(form.get(key) ?? "null"));
  } catch {
    return null;
  }
}

/**
 * POST (form: reference video, types, noModel, modelDescription, measured?, strip*, notes?) → { options: [{ id, label, hint, prompt }] }:
 * the uploaded Reel read into prompt options the user picks from and edits, one line per shot ("0–1.5s: action").
 * The browser measures the cuts and camera; the AI reads the pictures at many frames per second, then checks its own
 * plan against the Reel. Nothing is generated or charged here.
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
  const types = z.array(JewelryTypeSchema).min(1).max(10).catch(["earring"]).parse(readJson(form, "types"));
  const noModel = form.get("noModel") === "1";
  const model = String(form.get("modelDescription") ?? "").trim().slice(0, 500);
  const pieces = listPieces(types.map((type) => ({ type })));
  const one = types.length === 1 ? types[0] : "jewelry";
  const found = Measured.safeParse(readJson(form, "measured"));
  const measured = found.success ? found.data : null;
  const notes = z.array(z.string().max(200)).max(8).catch([]).parse(readJson(form, "notes"));

  if (!hasGeminiKey()) {
    const hook = `0–1.5s: A hand holds the ${one} up to the camera.\n1.5–3s: Hard cut: the model appears wearing the ${one}.\n3–5s: She flips her hair and the ${one} swings.\n5–8s: Ends on a close-up of the ${one}.`;
    return Response.json({ options: [{ ...OPTION_LABELS.hook, prompt: hook }], demo: true });
  }

  try {
    const strips = form.getAll("strip").filter((f): f is File => f instanceof File && f.type.startsWith("image/")).slice(0, 14);
    const seen: Part[] = [await fileToPart(reference, { fps: videoFps(measured?.seconds ?? 15) })];
    for (const [i, strip] of strips.entries()) seen.push({ text: `Shot ${i + 1}, first, middle and last moment:` }, await fileToPart(strip));
    const ask = { one, pieces, noModel, model, measured, notes };

    const draft = Plans.parse(await generateJson([...seen, { text: readQuestion(ask) }], { model: VIDEO_MODEL, temperature: 0.1 }));
    // The check can only improve the draft: if it fails, the draft is still a good reading.
    const plans = await generateJson([...seen, { text: checkQuestion(draft, ask) }], { model: VIDEO_MODEL, temperature: 0 })
      .then((json) => keepPiece(draft, Plans.parse(json), one))
      .catch((err) => {
        console.warn("reel check skipped:", err instanceof Error ? err.message : err);
        return draft;
      });

    const options = [
      { ...OPTION_LABELS.shotForShot, prompt: toPrompt(snap(plans.shotForShot, measured)) },
      { ...OPTION_LABELS.hook, prompt: toPrompt(snap(plans.hook, measured)) },
    ].filter((o) => o.prompt);
    if (!options.length) throw new Error("No shots found in the Reel.");
    return Response.json({ options });
  } catch (err) {
    return Response.json({ error: `Couldn't read the Reel: ${err instanceof Error ? err.message : "unknown error"}` }, { status: 502 });
  }
}
