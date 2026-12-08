import { BriefSchema } from "@/lib/brief";
import { fileToPart, generateImage, hasGeminiKey, type Part } from "@/lib/gemini";

export const maxDuration = 120;

const SHOT_COUNT = 4;
const VARIATIONS = [
  "Variation 1: as described.",
  "Variation 2: slightly wider framing that still shows the ear clearly.",
  "Variation 3: the model turns a little more toward the camera.",
  "Variation 4: closer crop with the earring as the hero.",
];

function files(form: FormData, key: string): File[] {
  return form.getAll(key).filter((f): f is File => f instanceof File && f.size > 0);
}

export async function POST(request: Request) {
  const form = await request.formData();
  const productPhotos = files(form, "product");
  const modelPhotos = files(form, "model");
  const brief = BriefSchema.safeParse(JSON.parse(String(form.get("brief") ?? "null")));
  const scale = String(form.get("scale") ?? "");
  const modelDescription = String(form.get("modelDescription") ?? "").trim().slice(0, 500);

  if (productPhotos.length < 1 || productPhotos.length > 4) {
    return Response.json({ error: "Add 1 to 4 product photos." }, { status: 400 });
  }
  if (modelPhotos.length > 3) {
    return Response.json({ error: "Add at most 3 model photos." }, { status: 400 });
  }
  if (modelPhotos.length === 0 && !modelDescription) {
    return Response.json({ error: "Add model photos or describe the model you want." }, { status: 400 });
  }
  if (!brief.success) {
    return Response.json({ error: "Create the shot brief first." }, { status: 400 });
  }

  if (!hasGeminiKey()) {
    // Demo mode: return placeholders so the whole flow can be tried without an API key.
    const shots = Array.from({ length: SHOT_COUNT }, (_, i) => ({ id: `demo-${i}`, url: null, demo: true }));
    return Response.json({ shots, demo: true });
  }

  const b = brief.data;
  const prompt = `Create a photorealistic editorial jewelry photo.
The first ${productPhotos.length} image(s) show the EARRING: reproduce it exactly (shape, color, material, details). Do not redesign it.
${
    modelPhotos.length
      ? `The next ${modelPhotos.length} image(s) show the MODEL: keep her face and features recognizable. She wears the earring.`
      : `The MODEL is an AI-generated person, not a real individual: ${modelDescription}. She wears the earring.`
  }
${scale}
Lighting: ${b.lighting}. Framing: ${b.framing}. Pose: ${b.pose}. Background: ${b.background}.
Color palette: ${b.palette.join(", ")}. Mood: ${b.mood}.
No text, logos or watermarks.`;

  const referenceParts: Part[] = [
    ...(await Promise.all(productPhotos.map(fileToPart))),
    ...(await Promise.all(modelPhotos.map(fileToPart))),
  ];

  const results = await Promise.allSettled(
    VARIATIONS.slice(0, SHOT_COUNT).map((v) => generateImage([{ text: `${prompt}\n${v}` }, ...referenceParts])),
  );

  const shots = results.map((r, i) =>
    r.status === "fulfilled"
      ? { id: `shot-${i}`, url: r.value, demo: false }
      : { id: `shot-${i}`, url: null, demo: false, error: r.reason instanceof Error ? r.reason.message : "Failed" },
  );

  if (shots.every((s) => !s.url)) {
    return Response.json({ error: `No shots came back: ${shots[0] && "error" in shots[0] ? shots[0].error : ""}` }, { status: 502 });
  }
  return Response.json({ shots, demo: false });
}
