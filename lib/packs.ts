/** What things cost, in shoots. A photo shoot is 1; a video costs about $1 to make, so it is 3. */
export const VIDEO_SHOOTS = 3;
/** One scene filmed again. */
export const SCENE_SHOOTS = 1;
/** Filming some scenes of a video again: 1 shoot a scene, never more than a new video. The whole video again is a new video. */
export function refilmShoots(scenes: number, whole = false): number {
  return whole ? VIDEO_SHOOTS : Math.min(VIDEO_SHOOTS, Math.max(1, scenes) * SCENE_SHOOTS);
}
export const shoots = (n: number) => `${n} ${n === 1 ? "shoot" : "shoots"}`;

/** One-time packs. Each keeps the price at or above ~$0.85 a shoot. */
export const PACKS = [
  { id: "small", credits: 5, priceCents: 500, name: "5 shoots" },
  { id: "medium", credits: 15, priceCents: 1300, name: "15 shoots", note: "Save 13%" },
  { id: "large", credits: 40, priceCents: 3400, name: "40 shoots", note: "Save 15%" },
] as const;
export type PackId = (typeof PACKS)[number]["id"];

export const dollars = (cents: number) => `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;
