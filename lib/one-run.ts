import { z } from "zod";

/**
 * Filming a whole Reel in ONE go: one AI, one light, one woman. Each shot is filmed a little longer than needed,
 * then the app finds the real cuts in the result and trims every shot to the exact length.
 */

export const FilmShot = z.object({ prompt: z.string().min(1).max(600), motion: z.string().max(900), seconds: z.number().min(0.3).max(10) });
export type FilmShot = z.infer<typeof FilmShot>;

const SPARE = 0.3;
const SHORTEST = 1;

/** How long each shot is filmed, when it starts, and the whole film's length in whole seconds. */
export function filmTimes(shots: { seconds: number }[]): { lengths: number[]; starts: number[]; total: number } {
  const lengths = shots.map((s) => Math.round(Math.max(SHORTEST, s.seconds + SPARE) * 10) / 10);
  const total = Math.max(4, Math.ceil(lengths.reduce((a, b) => a + b, 0) - 0.001));
  lengths[lengths.length - 1] = Math.round((lengths[lengths.length - 1] + total - lengths.reduce((a, b) => a + b, 0)) * 10) / 10;
  const starts = lengths.map((_, i) => Math.round(lengths.slice(0, i).reduce((a, b) => a + b, 0) * 10) / 10);
  return { lengths, starts, total };
}

type Film = {
  shots: FilmShot[];
  /** What the jewelry is and where it is worn, for example "an earring hanging from her earlobe". */
  jewelry: string;
  noModel: boolean;
  products: number;
  /** The camera movement at the cuts is added afterwards, exactly as measured in the Reel. */
  steady: boolean;
  /** Things that went wrong before and must be right this time. */
  fixes: string[];
};

export function filmPrompt({ shots, jewelry, noModel, products, steady, fixes }: Film): string {
  const { starts, lengths, total } = filmTimes(shots);
  const n = shots.length;
  const pics = n === 1 ? "Image 1 shows" : `Images 1 to ${n} show`;
  const last = n + products;
  return [
    `One vertical ${total}-second phone video made of ${n} shot${n === 1 ? "" : "s"}${n > 1 ? ", joined by hard straight cuts" : ""}. It must look like one real clip filmed by a friend on the same day, not like an advert: natural skin, ordinary light, small unposed movements, normal speed.`,
    `${pics} exactly how ${n === 1 ? "the shot starts" : "shots 1 to " + n + " start, in order"}: the same framing, distance, place, pose, hands and sizes from the shot's very first moment. Anyone in the picture is already there when the shot starts; nobody walks in, falls in or fades in unless the shot says so.`,
    `${products ? `Image${products > 1 ? "s" : ""} ${n + 1}${products > 1 ? ` to ${last}` : ""} show${products > 1 ? "" : "s"} the real jewelry (${jewelry}). ` : ""}The jewelry keeps exactly the same design, color, size and parts in every frame and only swings or catches light. No other jewelry.`,
    ...shots.map((s, i) => `${i ? "HARD CUT. " : ""}Shot ${i + 1} (${starts[i]}s to ${Math.round((starts[i] + lengths[i]) * 10) / 10}s), starts exactly as Image ${i + 1}: ${(s.motion.trim() || s.prompt).replace(/^hard cut[:,]?\s*/i, "")}`),
    `Across every cut keep the same light, colors, camera quality${noModel ? "" : ", face, hair, skin tone and clothes"}, and keep whatever the pictures show in the same spot exactly in that spot. Hands and objects have real, correct sizes next to the face and body.`,
    steady ? "Keep the camera steady: no pans, zooms or shakes unless a shot asks for one." : "",
    fixes.length ? `Most important, these went wrong before and must be right: ${fixes.join(" ")}` : "",
    "No text, no logos, no slow motion, no morphing.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

export const Problems = z.object({
  problems: z.array(z.object({ shot: z.coerce.number().int().min(1).max(10).catch(1), what: z.string(), fix: z.string(), serious: z.boolean().catch(false) })).max(12).catch([]),
});
export type Problem = z.infer<typeof Problems>["problems"][number];

/** What the checking AI is asked after filming, before the user sees the video. */
export function filmCheckQuestion(shots: FilmShot[], jewelry: string, noModel: boolean): string {
  const { starts, lengths } = filmTimes(shots);
  return `You are the last check before a shop owner sees this video. It was filmed from this plan:
${shots.map((s, i) => `Shot ${i + 1} (about ${starts[i]}–${Math.round((starts[i] + lengths[i]) * 10) / 10}s): ${s.prompt} Movement: ${s.motion}`).join("\n")}
${jewelry ? `The PRODUCT photos show the real jewelry: ${jewelry}.` : ""}
Watch the whole video and list only real problems a viewer would notice:
- a shot that doesn't start the way its plan says (someone walks, falls or fades in when they should already be there; the wrong distance or framing)
- something held or placed that jumps, slides or changes size when the plan keeps it in place
- the jewelry looking like a different design from the PRODUCT photos, changing during the video, or not worn where it belongs
${noModel ? "" : "- the person's face, hair or clothes changing between shots\n"}- light or colors changing between shots in the same place
- hands, faces or objects with wrong sizes or shapes, extra fingers, or things that look pasted on or frozen
- see-through clothes, text, logos or a missing shot
Cuts landing a little early or late are fine: they are trimmed afterwards.
Return JSON {"problems": [{"shot": 1, "what": "what is wrong, in simple words", "fix": "one short instruction that would prevent it", "serious": true}]}. serious is true only when the shop owner would refuse to post it. Return {"problems": []} when it is good.`;
}
