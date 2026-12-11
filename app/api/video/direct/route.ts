import { checkLimitUnlessOwner } from "@/lib/limits";
import { chargeCredits, currentUserId, refundCredits } from "@/lib/credits";
import { BriefSchema, JewelryTypeSchema, MAX_PIECES, hasVideoReference, listPieces, maxPiecesFor } from "@/lib/brief";
import { describePiece, generateImage, hasGeminiKey, type Part } from "@/lib/gemini";
import { makeGeminiVideoFrom, type VideoInput } from "@/lib/gemini-video";
import { hasFalKey, submitReferenceVideo } from "@/lib/fal";
import { MOTIONS, cameraLine } from "@/lib/motion";
import { directVideo } from "@/lib/director";
import { checkShootPass, shootPass } from "@/lib/pass";
import { z } from "zod";

// The video is made inside this request.
export const maxDuration = 300;

const MAX_IMAGES = 8;

function files(form: FormData, key: string): File[] {
  return form.getAll(key).filter((f): f is File => f instanceof File && f.size > 0 && f.type.startsWith("image/"));
}

async function image(file: File): Promise<VideoInput> {
  return { type: "image", data: Buffer.from(await file.arrayBuffer()).toString("base64"), mime_type: file.type };
}

/**
 * Video mode: a 5-second video made straight from the jewelry photos (plus model and outfit),
 * with no photo shoot first. 1 credit; remakes within 24 hours are free with the returned pass.
 */
export async function POST(request: Request) {
  const limited = await checkLimitUnlessOwner(request, "video");
  if (limited) return limited;
  if (!hasGeminiKey()) return Response.json({ id: `demo-${Date.now()}`, demo: true });

  const form = await request.formData();
  const types = z.array(JewelryTypeSchema).min(1).max(MAX_PIECES).safeParse(JSON.parse(String(form.get("types") ?? "[]")));
  if (!types.success) return Response.json({ error: "Add at least one piece." }, { status: 400 });
  if (types.data.length > maxPiecesFor("free")) {
    return Response.json({ error: "Basic combines up to 3 pieces." }, { status: 403 });
  }
  const brief = BriefSchema.safeParse(JSON.parse(String(form.get("brief") ?? "null")));
  if (!brief.success) return Response.json({ error: "Create the shot brief first." }, { status: 400 });
  const mismatched = new Set<number>(z.array(z.number().int()).catch([]).parse(JSON.parse(String(form.get("mismatched") ?? "[]"))));
  const noModel = form.get("noModel") === "1";
  const modelDescription = String(form.get("modelDescription") ?? "").trim().slice(0, 500);
  const scene = String(form.get("sceneDescription") ?? "").trim().slice(0, 500);
  const storyline = String(form.get("storyline") ?? "").trim().slice(0, 1000);
  const revision = String(form.get("revision") ?? "").trim().slice(0, 300);
  const secs = form.get("seconds") === "8" ? 8 : 5;
  const picked = MOTIONS.find((m) => m.id === form.get("motion") && m.prompt);
  const useDirector = form.get("motion") === "director";

  // Keep the request small: the first two photos of each piece, then model and outfit.
  const input: VideoInput[] = [];
  let count = 0;
  const add = async (label: string, list: File[]) => {
    const room = list.slice(0, Math.max(0, MAX_IMAGES - count));
    if (!room.length) return;
    input.push({ type: "text", text: label });
    for (const f of room) input.push(await image(f));
    count += room.length;
  };
  const blueprints: string[] = [];
  const elementUrls: { frontal: string; refs: string[] }[] = [];
  const elementTypes: string[] = [];
  const toUrl = (p: Part) => ("inline_data" in p ? `data:${p.inline_data.mime_type};base64,${p.inline_data.data}` : "");
  for (const [i, type] of types.data.entries()) {
    const all = files(form, `product${i}`);
    // A clean cutout shows only the jewelry; worn photos would make the video copy the person in them.
    const clean = all.filter((f) => f.name.includes("-clean"));
    const photos = (clean.length ? clean : all).slice(0, 2);
    const parts: Part[] = await Promise.all(
      photos.map(async (f) => ({ inline_data: { mime_type: f.type, data: Buffer.from(await f.arrayBuffer()).toString("base64") } })),
    );
    if (parts.length) {
      elementUrls.push({ frontal: toUrl(parts[0]), refs: parts.slice(1).map(toUrl) });
      elementTypes.push(type);
    }
    const confirmed = String(form.get(`description${i}`) ?? "").trim().slice(0, 900);
    const d = confirmed || (await describePiece(mismatched.has(i) ? "mismatched earring pair" : type, parts).catch(() => ""));
    if (d) blueprints.push(`PIECE ${i + 1} exact design (follow to the letter in every frame): ${d}`);
    if (!photos.length) return Response.json({ error: "Add photos for each piece." }, { status: 400 });
    await add(
      mismatched.has(i)
        ? `PIECE ${i + 1} (mismatched earring pair: one on each ear exactly as shown, never matching):`
        : `PIECE ${i + 1} (${type}):`,
      photos,
    );
  }
  if (!noModel) await add("MODEL (use only for the person, ignore any jewelry she wears):", files(form, "model").slice(0, 2));
  await add("OUTFIT (clothes or shoes; never jewelry):", files(form, "outfit").slice(0, 2));

  const b = brief.data;
  const wearing = listPieces(types.data.map((type) => ({ type })));
  const PlanSchema = z.object({ concept: z.string().max(300), shots: z.array(z.object({ prompt: z.string().max(800), seconds: z.number().min(1).max(10) })).min(1).max(5) });
  const given = PlanSchema.safeParse(JSON.parse(String(form.get("plan") ?? "null")));
  const plan = given.success
    ? { ...given.data, script: given.data.shots.map((x, i) => `Shot ${i + 1} (${x.seconds}s): ${x.prompt}`).join(" Cut to ") }
    : useDirector
    ? await directVideo({
        brief: b,
        wearing,
        noModel,
        seconds: secs,
        storyline,
        revision,
        model: noModel ? undefined : modelDescription || undefined,
        photos: input.filter((p): p is Extract<VideoInput, { type: "image" }> => p.type === "image").slice(0, 3).map((p) => ({ inline_data: { mime_type: p.mime_type, data: p.data } })),
      }).catch(() => null)
    : null;
  input.push({
    type: "text",
    text: [
      `A creative, photorealistic ${secs}-second vertical jewelry video of ${noModel ? `${wearing}, with no person in the shot${scene ? `. Setting: ${scene}` : ""}` : `a model wearing ${wearing}`}.`,
      !noModel && !files(form, "model").length && modelDescription ? `The model is an AI-generated person: ${modelDescription}.` : "",
      "Each PIECE image shows the real jewelry: reproduce every piece exactly (shape, color, material, size, details) and keep it identical in every frame. The ONLY jewelry in the video is the PIECE jewelry.",
      ...blueprints,
      "Never redesign, complete, simplify or 'improve' the jewelry: open shapes stay open, a profile stays a profile, no added eyes, outlines or parts.",
      files(form, "outfit").length ? (noModel ? "Style the OUTFIT items into the scene as props." : "The model wears the OUTFIT clothes and shoes.") : "",
      plan?.script
        ? `Follow this shot script exactly, with hard cuts between shots: ${plan.script}`
        : picked
        ? `Motion: ${picked.prompt}`
        : hasVideoReference(b)
          ? `Copy the reference video's camera movement, action and pacing: ${b.camera}.`
          : "Motion: slow, smooth cinematic push-in toward the jewelry.",
      hasVideoReference(b) ? `Framing like the reference: ${b.framing}. Pose: ${b.pose}.` : "",
      cameraLine(String(form.get("angle") ?? ""), String(form.get("move") ?? "")),
      storyline ? `What happens: ${storyline}.` : "",
      `Lighting: ${b.lighting}. Background: ${b.background}. Palette: ${b.palette.join(", ")}. Mood: ${b.mood}.`,
      "No text, logos or watermarks.",
      revision ? `Change requested by the user: ${revision}.` : "",
    ]
      .filter(Boolean)
      .join(" "),
  });

  const uid = await currentUserId();
  const charged = !(uid && checkShootPass(uid, String(form.get("pass") ?? "")));
  if (charged) {
    const refused = await chargeCredits(1, "video");
    if (refused) return refused;
  }
  try {
    if (hasFalKey() && elementUrls.length) {
      const finalText = (input[input.length - 1] as { text: string }).text;
      const modelImages = noModel ? [] : files(form, "model").slice(0, 1);
      const images = await Promise.all(
        modelImages.map(async (f) => `data:${f.type};base64,${Buffer.from(await f.arrayBuffer()).toString("base64")}`),
      );
      if (!noModel && !images.length && modelDescription) {
        // One portrait of the AI model, so every shot shows the same face, hair and makeup.
        const portrait = await generateImage(
          [
            {
              text: `A photorealistic fashion portrait, head and shoulders, of this AI-generated model (not a real person): ${modelDescription}. Plain light grey background, soft even light, no jewelry, neutral expression.`,
            },
          ],
          "9:16",
        ).catch(() => null);
        if (portrait) images.push(portrait);
      }
      const tags = elementUrls.map((_, i) => `@Element${i + 1}`).join(" and ");
      // Say what each piece is and where it is worn, or the video may wear an earring as a pendant.
      const WORN: Record<string, string> = {
        earring: "an earring hanging from her earlobe",
        ring: "a ring on her finger",
        bracelet: "a bracelet on her wrist",
        necklace: "a necklace around her neck",
      };
      const worn = elementUrls
        .map((_, i) => `@Element${i + 1} is ${noModel ? `a ${elementTypes[i]}` : WORN[elementTypes[i]] ?? `a ${elementTypes[i]}`}`)
        .join("; ");
      const falId = await submitReferenceVideo({
        // Multi-shot sends only the shot prompts, so everything that must hold in every shot goes in the rules.
        // Kling allows 512 characters per shot, so the rules that every shot keeps are short.
        rules: [
          `${worn}, exact as referenced, unchanged.`,
          noModel
            ? "No people."
            : images.length
              ? "Model: @Image1, same face and hair every shot."
              : modelDescription
                ? `Model, same every shot: ${modelDescription.slice(0, 110)}.`
                : "",
          `Look: ${b.lighting.slice(0, 70)}.`,
          "Photoreal, no effects.",
        ]
          .filter(Boolean)
          .join(" "),
        prompt: finalText,
        elements: elementUrls,
        images,
        shots: plan?.shots.map((x) => ({ ...x, prompt: x.prompt.replace(/the jewelry/gi, tags) })),
        seconds: secs,
      });
      return Response.json({ id: falId, demo: false, concept: plan?.concept, pass: charged && uid ? shootPass(uid) : String(form.get("pass") ?? "") });
    }
    const id = `g-${await makeGeminiVideoFrom(input)}`;
    return Response.json({ id, demo: false, concept: plan?.concept, pass: charged && uid ? shootPass(uid) : String(form.get("pass") ?? "") });
  } catch (err) {
    if (charged) await refundCredits(1, "video failed");
    return Response.json({ error: err instanceof Error ? err.message : "Couldn't make the video" }, { status: 502 });
  }
}
