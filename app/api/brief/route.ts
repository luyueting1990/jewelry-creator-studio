import { BriefSchema, EarringSizeSchema, scaleLine, type Brief } from "@/lib/brief";
import { fileToPart, generateJson, hasGeminiKey, type Part } from "@/lib/gemini";

export const maxDuration = 60;

const MAX_REFERENCE_BYTES = 20 * 1024 * 1024; // Gemini inline limit per request

const DEMO_BRIEF: Brief = {
  lighting: "Soft window light from the left, late afternoon, gentle shadows",
  framing: "Tight three-quarter profile close-up, ear and jawline in focus",
  pose: "Head tilted slightly down, hair tucked behind the ear, chin relaxed",
  background: "Warm cream plaster wall, slightly out of focus",
  palette: ["cream", "terracotta", "gold"],
  mood: "quiet, editorial, warm",
  camera: "static",
};

const INSTRUCTIONS = `You are an art director for a jewelry brand. Study the style reference and describe how to recreate its look in a new photo of a model wearing statement earrings.
Return JSON with exactly these keys: lighting, framing, pose, background, palette (array of 2-6 plain color names), mood (2-5 words), camera.
If the reference is a video, set camera to its camera movement and pacing (for example "slow push-in, 2 cuts in 5 seconds"); otherwise set camera to "static".
Always frame the shot so the ear and earring are clearly visible.`;

export async function POST(request: Request) {
  const form = await request.formData();

  const size = EarringSizeSchema.safeParse({
    lengthMm: Number(form.get("lengthMm")),
    widthMm: Number(form.get("widthMm")),
  });
  if (!size.success) {
    return Response.json({ error: "Enter the earring's length and width in mm." }, { status: 400 });
  }

  const reference = form.get("reference");
  const link = String(form.get("referenceLink") ?? "").trim();
  const storyline = String(form.get("storyline") ?? "").trim().slice(0, 1000);
  const hasFile = reference instanceof File && reference.size > 0;
  if (!hasFile && !link && !storyline) {
    return Response.json(
      { error: "Add a style reference (a link, an image or a video) or write a storyline." },
      { status: 400 },
    );
  }
  if (hasFile && reference.size > MAX_REFERENCE_BYTES) {
    return Response.json({ error: "The reference file must be 20 MB or smaller." }, { status: 413 });
  }

  const scale = scaleLine(size.data);

  if (!hasGeminiKey()) {
    const brief = storyline ? { ...DEMO_BRIEF, camera: `Follows the storyline: ${storyline}` } : DEMO_BRIEF;
    return Response.json({ brief, scale, demo: true });
  }

  const parts: Part[] = [{ text: INSTRUCTIONS }];
  if (hasFile) parts.push(await fileToPart(reference));
  if (link) parts.push({ text: `Style reference link (use its caption and context if you cannot open it): ${link}` });
  if (storyline) {
    parts.push({
      text: `The user also wrote this storyline for the video. Design the look to fit it, and set camera to a 5-second shot plan that tells it (movement, what happens, pacing): ${storyline}`,
    });
  }

  try {
    const raw = await generateJson(parts);
    const brief = BriefSchema.parse(raw);
    return Response.json({ brief, scale, demo: false });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return Response.json({ error: `Couldn't read the reference: ${message}` }, { status: 502 });
  }
}
