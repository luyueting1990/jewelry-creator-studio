import { checkLimitUnlessOwner } from "@/lib/limits";
import { chargeCredits, currentUserId, refundCredits } from "@/lib/credits";
import { ANGLES } from "@/lib/motion";
import { VIDEO_SHOOTS } from "@/lib/packs";
import { checkShootPass, framePass, hashImage, shootPass } from "@/lib/pass";
import { BriefSchema, JEWELRY, JewelryTypeSchema, MAX_PIECES, listPieces, maxPiecesFor, stackingLine } from "@/lib/brief";
import { ASPECT_RATIOS, checkJewelryMatch, dataUrlToPart, describePiece, fileToPart, generateImage, hasGeminiKey, type AspectRatio, type Part } from "@/lib/gemini";
import { z } from "zod";

export const maxDuration = 300;

const SHOT_COUNT = 4;
const MAX_PHOTOS_PER_PIECE = 4;
const MAX_PRODUCT_PHOTOS = 12; // keeps the image request small enough to stay accurate

const COMBO_VARIATIONS = [
  "close crop where the pieces meet, such as a hand near the ear or neck, soft daylight.",
  "front-facing half-body portrait, model looking into the camera, every piece visible, clean studio light.",
  "candid lifestyle moment outdoors from a three-quarter angle, warm golden-hour light, background blurred.",
  "playful styled shot with bold flash against a colored backdrop and crisp shadows.",
];

const STILL_VARIATIONS = [
  "the setting as described, at eye level.",
  "a top-down flat lay with a few styled props.",
  "the pieces on a stand or sculptural display, dramatic side light and long shadows.",
  "a macro close-up of the most detailed piece, shallow depth of field.",
];

function files(form: FormData, key: string): File[] {
  return form.getAll(key).filter((f): f is File => f instanceof File && f.size > 0);
}

export async function POST(request: Request) {
  const limited = await checkLimitUnlessOwner(request, "shots");
  if (limited) return limited;
  const form = await request.formData();
  const types = z
    .array(JewelryTypeSchema)
    .min(1)
    .max(MAX_PIECES)
    .safeParse(JSON.parse(String(form.get("types") ?? "[]")));
  if (!types.success) {
    return Response.json({ error: "Add at least one piece." }, { status: 400 });
  }
  // Until accounts exist (M4), everyone is on the free plan.
  const limit = maxPiecesFor("free");
  if (types.data.length > limit) {
    return Response.json({ error: `Basic combines up to ${limit} pieces. Members can combine up to 10.` }, { status: 403 });
  }
  const mismatchedIdx = new Set<number>(
    z.array(z.number().int()).catch([]).parse(JSON.parse(String(form.get("mismatched") ?? "[]"))),
  );
  const pieces = types.data.map((type, i) => ({
    type,
    photos: files(form, `product${i}`),
    mismatched: type === "earring" && mismatchedIdx.has(i),
  }));
  const modelPhotos = files(form, "model");
  const outfitPhotos = files(form, "outfit").slice(0, 4);
  const brief = BriefSchema.safeParse(JSON.parse(String(form.get("brief") ?? "null")));
  const scale = String(form.get("scale") ?? "");
  const modelDescription = String(form.get("modelDescription") ?? "").trim().slice(0, 500);
  const noModel = form.get("noModel") === "1";
  const aspectRaw = String(form.get("aspect") ?? "4:5");
  const aspect: AspectRatio = (ASPECT_RATIOS as readonly string[]).includes(aspectRaw) ? (aspectRaw as AspectRatio) : "4:5";
  const onlyRaw = form.get("only");
  const only = onlyRaw === null ? null : Number(onlyRaw);
  const revision = String(form.get("revision") ?? "").trim().slice(0, 300);
  const forVideo = form.get("forVideo") === "1";
  const countRaw = Number(form.get("count") ?? SHOT_COUNT);
  const count = forVideo ? 1 : [1, 2, 4].includes(countRaw) ? countRaw : SHOT_COUNT;
  const scene = noModel ? String(form.get("sceneDescription") ?? "").trim().slice(0, 500) : "";

  if (pieces.some((p) => p.photos.length < 1 || p.photos.length > MAX_PHOTOS_PER_PIECE)) {
    return Response.json({ error: "Add 1 to 4 photos for each piece." }, { status: 400 });
  }
  if (pieces.reduce((n, p) => n + p.photos.length, 0) > MAX_PRODUCT_PHOTOS) {
    return Response.json({ error: `Use at most ${MAX_PRODUCT_PHOTOS} product photos in total.` }, { status: 400 });
  }
  if (modelPhotos.length > 3) {
    return Response.json({ error: "Add at most 3 model photos." }, { status: 400 });
  }
  if (!noModel && modelPhotos.length === 0 && !modelDescription) {
    return Response.json({ error: "Add model photos or describe the model you want." }, { status: 400 });
  }
  if (only !== null && !(Number.isInteger(only) && only >= 0 && only < SHOT_COUNT)) {
    return Response.json({ error: "Unknown shot." }, { status: 400 });
  }
  if (!brief.success) {
    return Response.json({ error: "Create the shot brief first." }, { status: 400 });
  }

  if (!hasGeminiKey()) {
    // Demo mode: return placeholders so the whole flow can be tried without an API key.
    const slots = only === null ? [...Array(count).keys()] : [only];
    const shots = slots.map((i) => ({ id: `demo-${i}-${Date.now()}`, slot: i, url: null, demo: true }));
    return Response.json({ shots, demo: true });
  }

  // A new photo shoot costs 1 credit (a frame for a video costs the video); regenerating a shot of a paid shoot is free (needs its receipt).
  const charged = only === null;
  const price = forVideo ? VIDEO_SHOOTS : 1;
  const uid = await currentUserId();
  if (charged) {
    const refused = await chargeCredits(price, forVideo ? "video" : "shoot");
    if (refused) return refused;
  } else if (hasGeminiKey() && !(uid && checkShootPass(uid, String(form.get("pass") ?? "")))) {
    return Response.json({ error: "Start a new shoot first, then regenerate its shots." }, { status: 403 });
  }

  const b = brief.data;
  const wearing = listPieces(pieces);
  const prompt = `Create a photorealistic editorial jewelry photo of ${noModel ? `${wearing}, with no person in the shot` : `a model wearing ${wearing}${pieces.length > 1 ? " together" : ""}`}.
Each piece's images follow its label below: reproduce every piece exactly (shape, color, material, details). Do not redesign or merge them.
The ONLY jewelry in the photo is the labeled PIECE images. Any other jewelry seen in the model photos or the style reference (earrings, rings, necklaces, bracelets, piercings jewelry) must be removed, not kept or blended in.
${
    noModel
      ? `No people, hands or body parts: show only the jewelry and its setting.${scene ? ` Setting: ${scene}.` : ""}`
      : modelPhotos.length
        ? `The images labeled MODEL show the person: keep her face, hair and features recognizable, but use them only for the person. Ignore any jewelry she wears in them; replace it with the PIECE jewelry only.`
        : `The MODEL is an AI-generated person, not a real individual: ${modelDescription}.`
  }
${
    outfitPhotos.length
      ? noModel
        ? "The images labeled OUTFIT are clothing or shoes: style them into the scene as props next to the jewelry, matching their real colors and design. They are never jewelry."
        : "The images labeled OUTFIT are the clothes and/or shoes the model wears: reproduce them faithfully (color, fabric, cut, details), shown where the framing allows. Ignore any jewelry in them."
      : ""
  }
${scale}
${stackingLine(pieces)}
Lighting: ${b.lighting}. Framing: ${b.framing}. Pose: ${b.pose}. Background: ${b.background}.
Color palette: ${b.palette.join(", ")}. Mood: ${b.mood}.
No text, logos or watermarks.`;

  // An exact written blueprint of each piece keeps the image model from redesigning it.
  const photoParts = await Promise.all(pieces.map((p) => Promise.all(p.photos.map((f) => fileToPart(f)))));
  const blueprints = await Promise.all(
    pieces.map((p, i) => {
      const confirmed = String(form.get(`description${i}`) ?? "").trim().slice(0, 900);
      return confirmed ? Promise.resolve(confirmed) : describePiece(p.mismatched ? "mismatched earring pair" : p.type, photoParts[i]).catch(() => "");
    }),
  );
  const blueprintText = blueprints
    .map((d, i) => (d ? `PIECE ${i + 1} exact description (follow it to the letter): ${d}` : ""))
    .filter(Boolean)
    .join("\n");

  const referenceParts: Part[] = [];
  for (const [i, p] of pieces.entries()) {
    const label = p.mismatched
      ? `PIECE ${i + 1} (mismatched earring pair: the two earrings are different designs; put one on each ear exactly as shown and never make them match; show both ears):`
      : `PIECE ${i + 1} (${p.type}):`;
    referenceParts.push({ text: label }, ...photoParts[i]);
  }
  if (outfitPhotos.length) {
    referenceParts.push({ text: "OUTFIT:" }, ...(await Promise.all(outfitPhotos.map((f) => fileToPart(f)))));
  }
  if (!noModel && modelPhotos.length) {
    referenceParts.push({ text: "MODEL:" }, ...(await Promise.all(modelPhotos.map((f) => fileToPart(f)))));
  }

  const extra = noModel
    ? STILL_VARIATIONS
    : pieces.length === 1
      ? JEWELRY[pieces[0].type].variations
      : COMBO_VARIATIONS;
  const variations = extra.map(
    (v, i) =>
      `This is shot ${i + 1} of ${count} in a set, and each shot must look clearly different (camera angle, crop, pose, light and setting). Shot direction, which overrides the framing, pose and lighting above: ${v} Keep the jewelry exactly the same.`,
  );

  if (forVideo) {
    variations[0] = `This photo is the opening frame of a short video. Shot direction, which overrides the framing, pose and lighting above: ${extra[1]} Leave a little room around the jewelry for camera movement. Keep the jewelry exactly the same.`;
  }
  const slots = only === null ? [...Array(count).keys()] : [only];
  const anglePrompt = ANGLES.find((a) => a.id === form.get("angle") && a.id !== "auto")?.prompt.replace("Camera angle:", "Camera angle for this photo (overrides the angle in the shot direction):");
  const change = (anglePrompt ? `\n${anglePrompt}` : "") + (revision ? `\nRevision requested by the user, apply it while keeping everything else: ${revision}` : "");
  const finalCheck =
    "Final check before you answer: the jewelry must be an exact copy of the PIECE photos and descriptions: same silhouette, same lines and curves, open shapes stay open, same number of elements, same metal color, same thickness and same size. Never add stones, chains, outlines or details, never complete or simplify the design, never mirror it into a different design. If the shot direction conflicts with this, keep the jewelry exact and change the shot.";
  const allProductParts = photoParts.flat();
  const shoot = async (i: number): Promise<string> => {
    const parts = (extra: string): Part[] => [
      ...referenceParts,
      { text: `${prompt}\n${blueprintText}\n${variations[i]}${change}${extra}` },
      { text: finalCheck },
    ];
    const first = await generateImage(parts(""), aspect);
    // Check the jewelry against the product photos; redraw once with the exact mistakes if it drifted.
    const verdict = await checkJewelryMatch(allProductParts, first).catch(() => ({ match: true, major: false, problems: "" }));
    // Redraw only for a clearly different design: small drift isn't worth paying for a second image.
    if (verdict.match || !verdict.major) return first;
    // Edit the first photo rather than starting over, so only the jewelry changes.
    return generateImage(
      [
        ...referenceParts,
        { text: "PHOTO TO FIX:" },
        dataUrlToPart(first),
        {
          text: `Edit the PHOTO TO FIX: keep the person, pose, outfit, light and background exactly as they are, and redraw only the jewelry so it is an exact copy of the PIECE photos. Mistakes to fix: ${verdict.problems || "the jewelry does not match the PIECE photos"}.\n${blueprintText}`,
        },
        { text: finalCheck },
      ],
      aspect,
    ).catch(() => first);
  };
  const results = await Promise.allSettled(slots.map(shoot));

  const stamp = Date.now();
  const shots = results.map((r, k) =>
    r.status === "fulfilled"
      ? { id: `shot-${slots[k]}-${stamp}`, slot: slots[k], url: r.value, demo: false }
      : {
          id: `shot-${slots[k]}-${stamp}`,
          slot: slots[k],
          url: null,
          demo: false,
          error: r.reason instanceof Error ? r.reason.message : "Failed",
        },
  );

  if (shots.every((s) => !s.url)) {
    if (charged) await refundCredits(price, "shoot failed");
    return Response.json({ error: `No shots came back: ${shots[0] && "error" in shots[0] ? shots[0].error : ""}` }, { status: 502 });
  }
  const pass = uid ? shootPass(uid) : undefined;
  // Video mode: what was already paid covers this frame's video too.
  const videoPass = uid && forVideo && shots[0]?.url ? framePass(uid, hashImage(shots[0].url)) : undefined;
  return Response.json({ shots, demo: false, pass: charged ? pass : String(form.get("pass") ?? ""), videoPass });
}
