import { z } from "zod";

/** The longest movement prompt a user can write for one shot. */
export const MAX_MOTION = 900;

/**
 * What to film for one shot when there is no written movement yet: the shot itself, asked to really move.
 * Only used until the AI's suggestion arrives, or if it can't be reached.
 */
export function plainMotion(prompt: string): string {
  const shot = prompt.replace(/^hard cut[:,]?\s*/i, "").trim();
  return `${shot.charAt(0).toUpperCase()}${shot.slice(1)}${/[.!?]$/.test(shot) ? "" : "."} Natural, continuous movement at normal speed.`.slice(0, MAX_MOTION);
}

/** Reads the AI's movement prompts, one per shot in order; a missing or empty one falls back to the shot itself. */
export function readMotions(json: unknown, shots: string[]): string[] {
  const list = z.object({ motions: z.array(z.string().catch("")) }).catch({ motions: [] }).parse(json).motions;
  return shots.map((shot, i) => {
    const text = (list[i] ?? "").replace(/\s+/g, " ").trim();
    return text.length > 10 ? text.slice(0, MAX_MOTION) : plainMotion(shot);
  });
}
