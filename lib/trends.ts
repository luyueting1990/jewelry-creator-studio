import { z } from "zod";

export const TrendSchema = z.object({
  name: z.string(),
  hook: z.string(),
  moves: z.string(),
  feel: z.string(),
  music: z.string(),
  recipe: z.string(),
  why: z.string().optional(),
  hashtags: z.array(z.string()).max(8).optional(),
  search: z.string().optional(),
});
export type Trend = z.infer<typeof TrendSchema>;

/** The text the Creative director gets when someone taps "Make my version". */
export function trendToStoryline(t: Trend): string {
  return `Recreate the "${t.name}" trend. Hook: ${t.hook} Moves: ${t.moves} Feel: ${t.feel} Shot plan: ${t.recipe}`.slice(0, 1000);
}

/** Real links to see examples: hashtag pages and searches (never AI-invented post URLs). */
export function exampleLinks(t: Trend): { label: string; url: string }[] {
  const q = encodeURIComponent(t.search || t.name);
  const tags = (t.hashtags ?? []).map((h) => h.replace(/^#/, "").replace(/[^\w]/g, "")).filter(Boolean);
  return [
    { label: "See examples on TikTok", url: `https://www.tiktok.com/search/video?q=${q}` },
    ...(tags[0] ? [{ label: `#${tags[0]} on Instagram`, url: `https://www.instagram.com/explore/tags/${tags[0]}/` }] : []),
    { label: "See examples on YouTube Shorts", url: `https://www.youtube.com/results?search_query=${q}+shorts` },
  ];
}
