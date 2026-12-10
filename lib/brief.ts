import { z } from "zod";

/** The structured shot brief Gemini returns after reading the style reference. */
export const BriefSchema = z.object({
  lighting: z.string().describe("Light source, direction, softness, time of day"),
  framing: z.string().describe("Shot type and crop, e.g. tight profile close-up"),
  pose: z.string().describe("How the model holds her head, hands and hair"),
  background: z.string().describe("Setting and backdrop"),
  palette: z.array(z.string()).min(1).max(6).describe("Main colors as plain names"),
  mood: z.string().describe("Two to five words"),
  camera: z
    .string()
    .describe("Camera movement and pacing, only when the reference is a video; otherwise 'static'"),
  /** Set by the server: true only when the user gave a reference video or image. A camera line alone is not a reference. */
  reference: z.boolean().optional(),
  music: z
    .object({
      style: z.string().describe("Genre and feel, e.g. dreamy synth-pop"),
      bpm: z.number().int().min(50).max(200),
      search: z.array(z.string()).min(1).max(3).describe("Search phrases for royalty-free music libraries"),
    })
    .optional(),
});

export type Brief = z.infer<typeof BriefSchema>;

export const EarringSizeSchema = z.object({
  lengthMm: z.number().positive().max(300),
  widthMm: z.number().positive().max(200),
});

export const JewelryTypeSchema = z.enum(["earring", "ring", "bracelet", "necklace"]);
export type JewelryType = z.infer<typeof JewelryTypeSchema>;

/** Per-type wording. Only earrings ask for measurements; the others keep the proportions in the product photos. */
export const JEWELRY: Record<
  JewelryType,
  { label: string; plural: string; body: string; framing: string; pose: string; variations: string[] }
> = {
  earring: {
    label: "Earring",
    plural: "earrings",
    body: "ear",
    framing: "Tight three-quarter profile close-up, ear and jawline in focus",
    pose: "Head tilted slightly down, hair tucked behind the ear, chin relaxed",
    variations: [
      "tight side-profile macro of the ear, earring filling a third of the frame, soft daylight from the side.",
      "front-facing beauty portrait, model looking straight into the camera, both ears visible, clean studio light.",
      "candid lifestyle moment from a three-quarter back angle: model glancing over her shoulder outdoors, warm golden-hour light, background softly blurred.",
      "playful styled shot: hand lifting the hair away from the ear, bold flash lighting with a colored backdrop and crisp shadows.",
    ],
  },
  ring: {
    label: "Ring",
    plural: "rings",
    body: "hand",
    framing: "Close-up of the hand, ring finger in sharp focus, face softly out of focus behind",
    pose: "Hand resting lightly near the collarbone, fingers relaxed and slightly spread",
    variations: [
      "macro close-up of the ring finger from above, ring filling a third of the frame, soft daylight.",
      "hand resting near the face in a front-facing beauty portrait, clean studio light.",
      "candid lifestyle moment: hand holding a coffee cup or flower outdoors, warm golden-hour light, background blurred.",
      "playful styled shot: hand pressed against a colored backdrop, bold flash with crisp shadows.",
    ],
  },
  bracelet: {
    label: "Bracelet",
    plural: "bracelets",
    body: "wrist",
    framing: "Close-up of the wrist and forearm, bracelet in sharp focus",
    pose: "Arm bent, wrist turned slightly toward the camera, hand relaxed",
    variations: [
      "macro close-up of the wrist from the side, bracelet filling a third of the frame, soft daylight.",
      "half-body portrait with the wrist raised near the chin, model looking into the camera, clean studio light.",
      "candid lifestyle moment: arm in motion adjusting a sleeve or bag strap outdoors, warm golden-hour light, background blurred.",
      "playful styled shot: arm stretched across a colored backdrop, bold flash with crisp shadows.",
    ],
  },
  necklace: {
    label: "Necklace",
    plural: "necklaces",
    body: "neck and collarbone",
    framing: "Chest-up portrait, neckline and collarbone in sharp focus",
    pose: "Shoulders relaxed, chin lifted slightly, hair pushed back off the neck",
    variations: [
      "close crop of the collarbone and pendant from straight on, soft daylight.",
      "chest-up beauty portrait, model looking straight into the camera, clean studio light.",
      "candid lifestyle moment from the side, model laughing and looking away outdoors, warm golden-hour light, background blurred.",
      "playful styled shot: hand touching the necklace, bold flash against a colored backdrop with crisp shadows.",
    ],
  },
};

export function proportionLine(type: JewelryType): string {
  const j = JEWELRY[type];
  return `The ${type} is worn on the ${j.body}. Keep its exact proportions relative to the ${j.body} as shown in the product photos.`;
}

export type EarringSize = z.infer<typeof EarringSizeSchema>;

/** An average adult ear is about 60 mm tall; we describe the earring relative to it. */
export const AVERAGE_EAR_HEIGHT_MM = 60;

/**
 * Turns real measurements into a sentence an image model can follow.
 * Image models ignore millimetres but understand body landmarks.
 */
export function scaleLine({ lengthMm, widthMm }: EarringSize): string {
  const earLengths = lengthMm / AVERAGE_EAR_HEIGHT_MM;
  let reach: string;
  if (earLengths < 0.25) reach = "a small stud that sits on the earlobe";
  else if (earLengths < 0.5) reach = "a short drop that hangs just below the earlobe";
  else if (earLengths < 0.8) reach = "a drop that hangs about halfway to the jawline";
  else if (earLengths < 1.3) reach = "a statement drop that reaches the jawline";
  else reach = "an oversized statement piece that hangs below the jawline toward the neck";

  // An adult finger is roughly 18 mm wide.
  const fingers = Math.max(0.5, Math.round((widthMm / 18) * 2) / 2);
  return `The earring is ${lengthMm} mm long and ${widthMm} mm wide: ${reach}, about ${fingers} finger${fingers === 1 ? "" : "s"} wide. Keep this exact size relative to the ear.`;
}

/** Pieces that can be combined in one shoot. Members get more; accounts arrive with M4/M5. */
export const FREE_MAX_PIECES = 3;
export const MEMBER_MAX_PIECES = 10;
export type Plan = "free" | "member";
export const maxPiecesFor = (plan: Plan) => (plan === "member" ? MEMBER_MAX_PIECES : FREE_MAX_PIECES);
/** Hard ceiling the schema accepts; each route still checks the caller's plan with maxPiecesFor. */
export const MAX_PIECES = MEMBER_MAX_PIECES;

export const PieceSchema = z.object({
  type: JewelryTypeSchema,
  lengthMm: z.number().positive().max(300).optional(),
  widthMm: z.number().positive().max(200).optional(),
  /** Earrings whose left and right are different designs. */
  mismatched: z.boolean().optional(),
});
export type Piece = z.infer<typeof PieceSchema>;

export const PiecesSchema = z.array(PieceSchema).min(1).max(MAX_PIECES);

/** "the earring, the ring and the necklace" */
export function listPieces(pieces: Pick<Piece, "type">[]): string {
  const names = pieces.map((p, i) => {
    const same = pieces.filter((q) => q.type === p.type).length > 1;
    return same ? `${p.type} ${i + 1}` : p.type;
  });
  const all = names.map((n) => `the ${n}`);
  return all.length < 2 ? all[0] : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`;
}

/** One scale sentence per piece; earrings use mm, the rest keep photo proportions. */
export function piecesScale(pieces: Piece[]): string {
  return pieces
    .map((p, i) => {
      const line =
        p.type === "earring" && p.lengthMm && p.widthMm // without a size, keep the photo's proportions
          ? scaleLine({ lengthMm: p.lengthMm, widthMm: p.widthMm })
          : proportionLine(p.type);
      return pieces.length > 1 ? `Piece ${i + 1}: ${line}` : line;
    })
    .join("\n");
}

/** A sentence on how several pieces of the same kind are worn together (a ring stack, layered necklaces). */
export function stackingLine(pieces: Pick<Piece, "type">[]): string {
  const counts = pieces.reduce<Record<string, number>>((c, p) => ({ ...c, [p.type]: (c[p.type] ?? 0) + 1 }), {});
  const how: Record<JewelryType, string> = {
    earring: "worn as a curated ear stack across both ears or several piercings",
    ring: "stacked together across the fingers of one or both hands",
    bracelet: "layered together on the wrist",
    necklace: "layered at different lengths",
  };
  return (Object.entries(counts) as [JewelryType, number][])
    .filter(([, n]) => n > 1)
    .map(([type, n]) => `The ${n} ${JEWELRY[type].plural} are ${how[type]}; each stays distinct.`)
    .join(" ");
}

export function bodiesFor(pieces: Pick<Piece, "type">[]): string {
  const bodies = [...new Set(pieces.map((p) => JEWELRY[p.type].body))];
  return bodies.length < 2 ? bodies[0] : `${bodies.slice(0, -1).join(", ")} and ${bodies.at(-1)}`;
}

/** True only when the user really gave a reference with movement to copy. */
export function hasVideoReference(b: { reference?: boolean; camera?: string }): boolean {
  return b.reference === true && Boolean(b.camera) && b.camera !== "static";
}
