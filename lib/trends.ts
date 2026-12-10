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
  /** "caption": the post's real hashtags. "suggested": the AI's picks (no caption to read). */
  hashtagSource: z.enum(["caption", "suggested"]).optional(),
  /** What the AI actually watched: the whole video, only a cover image, or only the caption. */
  seen: z.enum(["video", "image", "caption"]).optional(),
  /** Shot-by-shot log of what is really on screen, with times. */
  shots: z.array(z.object({ time: z.string(), what: z.string() })).max(12).optional(),
  search: z.string().optional(),
});
export type Trend = z.infer<typeof TrendSchema>;

/** The text the Creative director gets when someone taps "Make my version". */
export function trendToStoryline(t: Trend): string {
  return `Recreate the "${t.name}" trend. Hook: ${t.hook} Moves: ${t.moves} Feel: ${t.feel} Shot plan: ${t.recipe}`.slice(0, 1000);
}

/** Real links to see examples: hashtag pages and searches (never AI-invented post URLs). */
export function exampleLinks(t: Trend): { label: string; url: string }[] {
  // Trend names are catchy, not searchable; use the search phrase and keep it about jewelry.
  const base = (t.search || t.hook || t.name).replace(/["“”]/g, "").slice(0, 60);
  const q = encodeURIComponent(/jewel|earring|ring|necklace|bracelet|charm|chain/i.test(base) ? base : `${base} jewelry`);
  const tags = (t.hashtags ?? []).map((h) => h.replace(/^#/, "").replace(/[^\w]/g, "")).filter(Boolean);
  return [
    // Hashtag pages only show videos tagged with that exact tag, unlike TikTok search, which drifts off topic.
    ...(tags[0] ? [{ label: `Browse #${tags[0]} on TikTok`, url: `https://www.tiktok.com/tag/${tags[0]}` }] : []),
    ...(tags[0] ? [{ label: `Browse #${tags[0]} on Instagram`, url: `https://www.instagram.com/explore/tags/${tags[0]}/` }] : []),
    { label: "Search YouTube Shorts", url: `https://www.youtube.com/results?search_query=${q}+shorts` },
  ];
}
