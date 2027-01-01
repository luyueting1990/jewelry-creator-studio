import { checkLimitUnlessOwner } from "@/lib/limits";
import { chargeCredits, currentUserId, currentUserIsOwner, refundCredits } from "@/lib/credits";
import { BriefSchema, JewelryTypeSchema, MAX_PIECES, listPieces } from "@/lib/brief";
import { checkJewelryMatch, describePiece, fileToPart, generateImage, generateJson, hasGeminiKey, type Part } from "@/lib/gemini";
import { VIDEO_SHOOTS } from "@/lib/packs";
import { checkVideoPass, videoPass } from "@/lib/pass";
import { lookLine } from "@/lib/looks";
import { nobodyIn, namesJewelry } from "@/lib/who";
import { findChange, showsJewelry, untilChange, type Stage } from "@/lib/change";
import { closeUpFromWornPhoto } from "@/lib/closeup";
import { WORN, heldOrLying } from "@/lib/worn";
import { MAX_HELP_PHOTOS, cleanName, mentions, plainText, pointAtPhotos } from "@/lib/help-photos";
import { z } from "zod";

export const maxDuration = 300; // a close-up takes about a minute and a half

function files(form: FormData, key: string): File[] {
  return form.getAll(key).filter((f): f is File => f instanceof File && f.size > 0 && f.type.startsWith("image/"));
}

/** One sentence per help photo, for the close-up path that only takes words. Skipped quietly if it can't be read. */
async function describeHelp(names: string[], photos: Part[]): Promise<string[]> {
  if (!photos.length) return [];
  const json = (await generateJson(
    [...photos, { text: `For each of these ${photos.length} photos in order, describe in one plain sentence (under 30 words) the place, or the main object if it is a photo of an object, with its colors and light. No people, no jewelry. Return JSON {"photos": ["...", ...]}.` }],
    { temperature: 0.2 },
  ).catch(() => null)) as { photos?: unknown[] } | null;
  return names.flatMap((n, i) => (typeof json?.photos?.[i] === "string" ? [`${n}: ${json.photos[i]}`] : []));
}

/**
 * Image-first mini movie, step 1: the opening still of one shot (Nano Banana), checked against the real jewelry.
 * The first still pays for the whole video and returns a pass; the other stills, redos and the first filming are included with it.
 * Later stills get the first one as "anchor" so every shot has the same model, outfit and light.
 */
export async function POST(request: Request) {
  const limited = await checkLimitUnlessOwner(request, "stills");
  if (limited) return limited;
  if (!hasGeminiKey()) return Response.json({ error: "Video is not set up yet." }, { status: 503 });

  const form = await request.formData();
  // A video whose first picture is the user's own: it is paid for here, and the receipt covers the pictures the AI still makes.
  if (form.get("open") === "1") {
    const uid = await currentUserId();
    const old = String(form.get("pass") ?? "");
    if (uid && checkVideoPass(uid, old)) return Response.json({ pass: old });
    const refused = await chargeCredits(VIDEO_SHOOTS, "video");
    return refused ?? Response.json({ pass: uid ? videoPass(uid) : "" });
  }
  const types = z.array(JewelryTypeSchema).min(1).max(MAX_PIECES).safeParse(JSON.parse(String(form.get("types") ?? "[]")));
  if (!types.success) return Response.json({ error: "Add at least one piece." }, { status: 400 });
  const brief = BriefSchema.safeParse(JSON.parse(String(form.get("brief") ?? "null")));
  if (!brief.success) return Response.json({ error: "Create the shot brief first." }, { status: 400 });
  const written = String(form.get("shot") ?? "").trim().slice(0, 600);
  if (!written) return Response.json({ error: "Plan the mini movie first." }, { status: 400 });
  // Help photos (a place, a flower, a prop): only the ones this scene's text mentions are used.
  const helpNames = z.array(z.string()).catch([]).parse(JSON.parse(String(form.get("helpNames") ?? "[]")));
  const helps = files(form, "help")
    .slice(0, MAX_HELP_PHOTOS)
    .map((file, i) => ({ file, name: cleanName(helpNames[i] ?? "") }))
    .filter((h) => h.name && mentions(written, h.name));
  // A transformation is made only when this scene's own text asks for one ("the rose turns into the earring").
  const change = findChange(plainText(written));
  const stage: Stage | null = change ? (z.enum(["before", "middle", "after"]).catch("before").parse(form.get("stage")) as Stage) : null;
  // The later pictures of a change are edits of its first one, which already shows the help photos: sending them again would bring the old thing back.
  if (stage && stage !== "before") helps.length = 0;
  // Halfway, what happens after the change hasn't happened yet: "then it hangs from her ear" would already put it there.
  const shot = pointAtPhotos(stage === "middle" ? untilChange(written) : written, helps.map((h) => h.name));
  // Only a hand, or nobody: no model is added, and no jewelry the scene doesn't name.
  const alone = nobodyIn(plainText(written));
  const jewelryShown = change ? showsJewelry(change, stage!) : !alone || namesJewelry(plainText(written));
  const concept = String(form.get("concept") ?? "").slice(0, 300);
  const fix = String(form.get("fix") ?? "").trim().slice(0, 300);
  const noModel = form.get("noModel") === "1";
  const modelDescription = String(form.get("modelDescription") ?? "").trim().slice(0, 500);
  const scene = String(form.get("sceneDescription") ?? "").trim().slice(0, 500);
  const mismatched = new Set<number>(z.array(z.number().int()).catch([]).parse(JSON.parse(String(form.get("mismatched") ?? "[]"))));
  const b = brief.data;
  // The user's color vibe, already in words (read from their second video in the browser).
  const vibe = String(form.get("vibe") ?? "").replace(/\s+/g, " ").slice(0, 300);
  const look = `${vibe ? `light and color grade: ${vibe} (this wins over any other light or color words). ` : ""}${lookLine(String(form.get("look") ?? "brief"), `${b.lighting}; background ${b.background}; palette ${b.palette.join(", ")}`)}`;

  const parts: Part[] = [];
  const productParts: Part[] = [];
  const blueprints: string[] = [];
  const wornParts: Part[] = []; // the first piece's photos of it being worn (not the clean close-up)
  for (const [i, type] of types.data.entries()) {
    const all = files(form, `product${i}`);
    if (!all.length) return Response.json({ error: "Add photos for each piece." }, { status: 400 });
    // The clean close-up first: it shows only the jewelry, sharp.
    const photos = [...all.filter((f) => f.name.includes("-clean")), ...all.filter((f) => !f.name.includes("-clean"))].slice(0, 4);
    const ps = await Promise.all(photos.map((f) => fileToPart(f)));
    productParts.push(...ps);
    if (i === 0) photos.forEach((f, k) => !f.name.includes("-clean") && wornParts.push(ps[k]));
    const kind = mismatched.has(i) ? "mismatched earring pair" : type;
    // Before the change the jewelry isn't there yet, so its photos would only leak into the picture.
    if (!jewelryShown) continue;
    // Halfway, the photos of it being worn make the AI put a second one on her: words are enough for a thing that is still changing.
    const inWords = stage === "middle";
    if (!inWords) parts.push({ text: `PIECE ${i + 1} (${kind}). The real product: copy it exactly, including HOW it sits on the body as the worn photos show (ignore the person in them):` }, ...ps);
    // The brand's confirmed description wins; otherwise the AI reads the photos.
    const confirmed = String(form.get(`description${i}`) ?? "").trim().slice(0, 900);
    const d = confirmed || (await describePiece(kind, ps).catch(() => ""));
    if (d && inWords) blueprints.push(`What it is turning into, in words (its materials, colors and small details only; the parts about wearing it do not apply yet): ${d}`);
    else if (d) blueprints.push(`PIECE ${i + 1} exact design${confirmed ? " (confirmed by the brand, follow it to the letter)" : ""}: ${d}`);
  }
  const anchor = files(form, "anchor")[0];
  const startFrameFile = files(form, "start")[0];
  // Close-ups start from the brand's own worn photo: the piece in it is kept as it is and only the rest is painted,
  // so it is the real one and is never redrawn. Wider shots still draw the scene from the references.
  const closeUp = /close[- ]?up|macro|on her ear|ear fills|fill(s)? the frame/i.test(shot);
  let base: Part | null = null;
  // A close-up in which the AI has to draw the jewelry: the user is told, so they compare it with their piece.
  let drawnNote = "";
  // "What should change?": the picture as it is, so only what the user asks for is redrawn.
  const now = fix ? files(form, "now")[0] : undefined;
  if (closeUp && jewelryShown && !now && !stage && !startFrameFile && types.data.length === 1) {
    const type = types.data[0];
    // A hand can wear a ring or a bracelet by itself; an earring or a necklace needs a person in the scene.
    const worn = !noModel && !heldOrLying(plainText(written)) && !(alone && (type === "earring" || type === "necklace"));
    if (worn && wornParts.length) {
      const pick = (await generateJson(
        [...wornParts, { text: `Which of these ${wornParts.length} photos shows the ${type} worn by a person (${WORN[type]}) the largest and sharpest? Reply JSON {"index": n} with n from 0, or {"index": -1} if none shows it worn.` }],
        { temperature: 0 },
      ).catch(() => null)) as { index?: number } | null;
      // When this question can't be answered (the reader is busy), the first photo is used: a real photo beats a drawn piece.
      const n = pick ? Number(pick.index) : 0;
      if (Number.isInteger(n) && n >= 0 && n < wornParts.length) base = wornParts[n];
    }
    if (!base) drawnNote = worn ? `The AI drew your ${type} here, because none of your photos shows it being worn. Compare it with your real one, or add a photo of it being worn.` : `The AI drew your ${type} here. Compare it with your real one.`;
  }
  // A shot that is the same frame as another (a reveal: same hand, same earring, same spot, only the model added
  // or removed) is drawn as an edit of that still, so everything else stays identical across the cut.
  const same = files(form, "same")[0];
  if (now) parts.push({ text: `THE PICTURE NOW: the user likes this picture except for one thing. Edit THIS photo and give it back the same, pixel for pixel where possible: the same camera, framing, place, light, person, face, hair, pose, clothes, hands and jewelry. Change ONLY this: "${fix}". The Shot already says how it should look. Where something gets smaller or goes away, show the real scene behind it:` }, await fileToPart(now));
  if (same && change && stage !== "before") {
    parts.push({ text: `THE SAME TAKE, earlier: this photo is this shot's first moment, before ${change.from} changes. Edit THIS photo. Keep the camera, framing, place, light, the person, her pose and look, ${stage === "after" ? `and the clothes exactly the same, pixel for pixel where possible. Hands stay too, unless the Shot says they let go or leave: then show them the way they end up, or gone. Change ONLY that and ${change.from}:` : `the clothes, and every hand and finger exactly the same, pixel for pixel where possible. Change ONLY ${change.from}:`}` }, await fileToPart(same));
  } else if (same) parts.push({ text: "SAME FRAME: this exact photo is the other side of a hard cut. Keep the camera, framing, background, light, any hand, how it holds the jewelry, and the jewelry itself exactly the same, pixel for pixel where possible. Change ONLY what the Shot says changes (for example: the model is now there, or not there yet):" }, await fileToPart(same));
  // End frame: the same shot a moment later, drawn from its approved start frame.
  const startFrame = startFrameFile;
  if (startFrame) parts.push({ text: "START FRAME of this same shot (approved). Keep the same model, face, hair, makeup, outfit, jewelry, place, light and color grade:" }, await fileToPart(startFrame));
  if (anchor) parts.push({ text: `ANCHOR: another still of this same film. ${alone ? "Copy ONLY the place, the light and the color grade, and leave the person in it out." : "Copy ONLY the model's identity (face, hair, makeup), the outfit, the backdrop and the color grade."} ${same ? "The framing comes from the SAME FRAME photo above, not from this one:" : "Do NOT copy its framing, camera distance, angle or pose: this shot must look clearly different, framed exactly as the Shot says:"}` }, await fileToPart(anchor));
  const model = noModel || alone ? [] : files(form, "model").slice(0, 1);
  if (model.length) parts.push({ text: "MODEL: use only this person's face, hair and look (ignore any jewelry she wears):" }, await fileToPart(model[0]));
  const outfit = files(form, "outfit").slice(0, 1);
  if (outfit.length) parts.push({ text: "OUTFIT (clothes or shoes only):" }, await fileToPart(outfit[0]));
  const helpParts = await Promise.all(helps.map((h) => fileToPart(h.file)));
  helps.forEach((h, i) =>
    parts.push(
      { text: `HELP PHOTO "${h.name}" (the user's reference; the Shot says where it goes). If it shows an object, draw that same object: same kind, shape, color and details. If it shows a place, set the shot in that same place, with its light. Never copy a person or jewelry from it:` },
      helpParts[i],
    ),
  );

  const wearing = listPieces(types.data.map((type) => ({ type })));
  /** Which moment of the transformation this picture is. */
  const moment =
    !change || !stage
      ? ""
      : stage === "before"
        ? `THIS PICTURE IS THE MOMENT BEFORE THE CHANGE, and that overrides the Shot: later ${change.from} becomes ${change.to}, but nothing has changed yet. Show ${change.from} complete, real, natural and at its real size, exactly where the Shot puts it and held or placed the way the Shot says. ${jewelryShown ? "" : `There is NO jewelry anywhere in this picture: not in the hand, not on her ears, neck or fingers, and no sign of ${change.to}.`}`
        : stage === "middle"
          ? `THIS PICTURE IS HALFWAY THROUGH THE CHANGE, and that overrides the Shot and every size rule: ${change.from} is becoming ${change.to}. It is ONE single object, exactly where it was, still held or resting exactly the same way, with a size in between the two. It still has the outline, the pose and the parts of ${change.from}, but every part of it is now made of the real materials, colors and finish of ${change.to}, as if ${change.from} had been crafted as ${change.to} at a larger size. The whole object has changed evenly: not half and half, not two objects side by side or joined, no extra stone or part added next to it, not a see-through overlay, nothing floating, no smoke, sparkles or light effects. Every part of it has changed, small parts like leaves too: nothing of the real ${change.from.replace(/^(?:the|a|an|her|his|my|your|our|this)\s+/i, "").replace(/^real\s+/i, "")} is left. It is the only one: ${change.to} is not worn, held or lying anywhere else yet.`
          : `THIS PICTURE IS THE MOMENT THE CHANGE IS FINISHED, and that overrides the Shot: ${change.from} is completely gone and ${change.to} is there instead, exactly where the Shot says it ends up; when the Shot doesn't say, exactly where ${change.from} was, held or resting the same way, at its own real size.${jewelryShown ? "" : " There is no jewelry in this picture any more."}`;
  const prompt = [
    startFrame
      ? `The CLOSING frame of one shot in a vertical 9:16 jewelry fashion film${concept ? ` ("${concept}")` : ""}, about two seconds after the START FRAME: the action in the Shot has happened and the camera has continued its move. A real, photorealistic photo, tack-sharp. If she turns toward the camera in this shot, her face is clearly visible here.`
      : `The opening frame of one shot in a vertical 9:16 jewelry fashion film${concept ? ` ("${concept}")` : ""}. A real, photorealistic photo, shot on a high-end cinema camera, tack-sharp.`,
    `SHOT (the most important instruction; it may be written casually by the user, so read its intent, and it overrides every default below: who is in frame, whether a person appears at all, where the jewelry is (worn, held in a hand, lying somewhere), time of day and light): ${shot}`,
    moment,
    "Follow the Shot's shot size, lens, angle and action exactly; a wide shot shows her full body or at least from the knees up, a macro fills the frame with the jewelry.",
    alone
      ? `NOBODY IS IN THIS PICTURE${same ? ", even when the SAME FRAME photo shows a person: remove that person completely, with every part of them but the hand the Shot names, and show the place behind them" : ""}. ${/\b(?:hands?|fingers?|arms?)\b/i.test(written) ? "A hand comes in from the edge of the frame, with at most its wrist, forearm and sleeve." : ""} No model, no face, no ear, no hair, no body, and when the Shot says the place is empty, no people in the background either.${jewelryShown ? "" : " There is no jewelry in this picture."}`
      : noModel
      ? `No person: ${wearing} styled in the scene${scene ? `. Setting: ${scene}` : ""}.`
      : `Unless the Shot says no person is in frame or only names a hand, a model${change ? "" : ` wearing ${wearing}`}.${!model.length && modelDescription ? ` The model is an AI-generated person: ${modelDescription}. Match this description exactly (hair color, skin, face, outfit), even if an earlier still shows no person.` : ""}`,
    `Look (unless the Shot says otherwise, e.g. daytime instead of night): ${look}. Mood: ${b.mood}.`,
    helps.length
      ? `This Shot uses ${helps.map((h) => `HELP PHOTO "${h.name}"`).join(" and ")}: it must be clearly recognizable. A place from a HELP PHOTO replaces the look's and the ANCHOR's background. If the Shot is only about an object from a HELP PHOTO and names no jewelry and no person, show only what the Shot says and leave the jewelry out.`
      : "",
    stage === "middle"
      ? `The object that is changing stays where it is in the first moment, whether it is held, lying somewhere or already on the body. It is the only one: there is no second ${change!.to.replace(/^(?:the|a|an|her|his|my|your|our|this)\s+/i, "")} and no other jewelry anywhere else.`
      : !jewelryShown ? "" : "The PIECE jewelry is the hero: copy it from its photos, never redesign it. Keep the same parts and exactly how they sit on the ear, as in the worn product photos (for example a front piece on the lobe with a post through the piercing and a part hanging from behind the lobe stays exactly that way; never turn it into a hook earring or a dangle hanging under the front piece), the same silhouette, every line and opening, colors, metal and proportions and render it crisp with clean, smooth edges and correct real-world size. No other jewelry appears.",
    ...blueprints,
    !jewelryShown || stage === "middle" ? "" : "Never redesign, complete, simplify or 'improve' the jewelry: open shapes stay open, a profile stays a profile.",
    closeUp && !change ? "In this close-up the jewelry is large: it fills at least a quarter of the frame, tack-sharp, every detail visible." : "",
    noModel || alone || change ? "" : "Unless the Shot says the jewelry is held or placed somewhere: earrings are worn on her ears (both ears if visible), placed exactly as in the worn product photos, at true size, never floating. When the Shot says a hand holds an earring, the hand holds exactly what the Shot says, the way the Shot says, at true size. When the Shot shows her AND a hand holding earrings (a reveal), she ALSO wears the same earrings on her ears: frame her close enough (head and shoulders or closer), hair tucked behind her ears, so the earrings on her ears are clearly visible and in focus, as well as the pair in the hand.",
    jewelryShown ? `Each PIECE keeps its own type (${types.data.join(", ")}): never turn it into a different kind of jewelry (an earring never becomes a ring or pendant).` : "",
    noModel || alone || change || types.data.some((t) => t === "ring" || t === "bracelet")
      ? ""
      : "Her hands, fingers and wrists never WEAR jewelry (no rings, no bracelets). Unless the Shot says the hand holds the earrings, a hand in the shot frames her face or ear so the earring on her ear stays clearly visible.",
    noModel || alone || startFrame || (stage && stage !== "before") ? "" : "If her face appears at any point in this shot (she turns toward the camera, looks up, a reveal), it is already visible in this first frame, at least in profile: never start on the back of her head and reveal her face later.",
    `Natural skin texture, natural hands. ${stage && stage !== "before" ? "" : "The pose is mid-movement (caught in motion), not a stiff posed portrait. "}No text, logos, graphics or effects.`,
    fix ? `Change requested by the user: ${fix}.` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const uid = await currentUserId();
  const charged = !(uid && checkVideoPass(uid, String(form.get("pass") ?? "")));
  if (charged) {
    // Only a first picture may start a new video: a picture that follows another one must never be charged as a whole video.
    const follows = Boolean(fix) || ["anchor", "start", "same", "now"].some((k) => files(form, k).length);
    if (follows && uid && !(await currentUserIsOwner().catch(() => false))) return Response.json({ error: "This video is more than a day old, so its pictures can't be changed any more. Make a new video to change them." }, { status: 403 });
    const refused = await chargeCredits(VIDEO_SHOOTS, "video");
    if (refused) return refused;
  }
  try {
    let warning = drawnNote;
    // Close-up: keep the real piece pixel for pixel (masked edit of the brand's worn photo).
    if (base && "inline_data" in base) {
      const sceneText = [
        noModel ? "" : model.length ? "" : modelDescription ? `The model: ${modelDescription}.` : "",
        // The user's own words come first: a place or light from the Reel's look must never replace the one they wrote.
        `The place, light and clothes, in the user's own words (these win over everything below): ${plainText(written)}`,
        scene ? `Setting: ${scene}.` : "",
        `Look, only where the words above say nothing about it: ${look}. Mood: ${b.mood}.`,
        // This path keeps the real piece and redraws the rest from words, so a help photo is put into words here.
        ...(await describeHelp(helps.map((h) => h.name), helpParts)),
        fix ? `Change requested: ${fix}.` : "",
      ].filter(Boolean).join(" ");
      const tell: string[] = [];
      const exact = await closeUpFromWornPhoto(base.inline_data, sceneText, types.data[0], String(form.get("description0") ?? "").trim().slice(0, 900), tell).catch((e) => {
        console.error("real close-up failed:", e instanceof Error ? e.message : e);
        // Never swap in a drawn earring without saying so: stop, and let the user decide.
        throw new Error(`The app couldn't keep your real ${types.data[0]} in this close-up, so it didn't draw one. Press Redo to try again, or add your own photo for this scene under “Reuse a finished photo”.`);
      });
      return Response.json({ image: exact, warning: tell.join(" ") || warning, exact: true, pass: charged && uid ? videoPass(uid) : String(form.get("pass") ?? "") });
    }
    let image = await generateImage([...parts, { text: prompt }], "9:16");
    // The half-changed thing and a picture without the jewelry can't match the product photos, so only real ones are checked.
    const check = !jewelryShown || stage === "middle" ? null : await checkJewelryMatch(productParts, image, helps.length || change ? shot : undefined).catch(() => null);
    if (check?.major) {
      // One redraw that names exactly what was wrong.
      const redrawn = await generateImage(
        [...parts, { text: `${prompt}\nA previous attempt got the jewelry wrong: ${check.problems}. Fix that: match the PIECE photos exactly.` }],
        "9:16",
      ).catch((e) => {
        console.warn("redraw failed, keeping the first picture:", e instanceof Error ? e.message : e);
        return null; // the first picture is already paid for: show it with its warning instead of losing it
      });
      if (redrawn) image = redrawn;
      const again = !redrawn ? check : await checkJewelryMatch(productParts, image, helps.length || change ? shot : undefined).catch(() => null);
      if (again?.major) warning = again.problems || "The jewelry may not match exactly. Try Redo.";
    }
    return Response.json({ image, warning, pass: charged && uid ? videoPass(uid) : String(form.get("pass") ?? "") });
  } catch (err) {
    if (charged) await refundCredits(VIDEO_SHOOTS, "keyframe failed");
    return Response.json({ error: err instanceof Error ? err.message : "Couldn't make the still" }, { status: 502 });
  }
}
