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
});

export type Brief = z.infer<typeof BriefSchema>;

export const EarringSizeSchema = z.object({
  lengthMm: z.number().positive().max(300),
  widthMm: z.number().positive().max(200),
});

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
