import { z } from "zod";

export const TrendSchema = z.object({
  name: z.string(),
  hook: z.string(),
  moves: z.string(),
  feel: z.string(),
  music: z.string(),
  recipe: z.string(),
  why: z.string().optional(),
});
export type Trend = z.infer<typeof TrendSchema>;

/** The text the Creative director gets when someone taps "Make my version". */
export function trendToStoryline(t: Trend): string {
  return `Recreate the "${t.name}" trend. Hook: ${t.hook} Moves: ${t.moves} Feel: ${t.feel} Shot plan: ${t.recipe}`.slice(0, 1000);
}
