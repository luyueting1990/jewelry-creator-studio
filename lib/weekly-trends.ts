import { searchGrounded } from "./gemini";
import { TrendSchema, type Trend } from "./trends";
import { z } from "zod";

// Trends move weekly; one search serves everyone for 12 hours (per server instance).
let cache: { at: number; trends: Trend[]; sources: { title: string; url: string }[] } | null = null;
const TTL = 12 * 60 * 60 * 1000;

/** This week's AI-picked jewelry Reel trends, researched with Google Search. */
export async function weeklyTrends(): Promise<{ at: number; trends: Trend[]; sources: { title: string; url: string }[] }> {
  if (cache && Date.now() - cache.at < TTL) return cache;
  const today = new Date().toISOString().slice(0, 10);
  const { text, sources } = await searchGrounded(
    `Today is ${today}. Search the web for what short-form video formats are trending RIGHT NOW (the last few weeks) on Instagram Reels and TikTok, especially for jewelry, accessories and small fashion brands: trend reports, TikTok Creative Center, marketing blogs, news.
Pick the 6 most CREATIVE, visually striking formats a jewelry brand could make this week: think fashion-campaign and art-directed Reels (bold transitions, surreal or dreamy edits, macro and wide-angle play, stop-motion, match cuts, playful graphic moments, unexpected settings), like the ads of Jacquemus, Bottega Veneta, Kive or viral indie jewelry brands. Skip plain formats like product tests, unboxings, talking to camera, founder stories or text-only memes. Each must be something an AI video tool can film with the brand's jewelry. For each, return:
- name (max 6 words), why (one sentence: why it's working now), hook (first 1-2 seconds), moves (camera, cuts, pacing), feel (light, setting, mood), music (kind of audio, no song names), hashtags (3-5 real, SPECIFIC hashtags people use for this exact format, without #: niche or mid-size tags that name the format or style, e.g. "earringstackreveal", "jewelrytransition", "charmnecklacediy"; never generic giant tags like "jewelry", "earrings", "earstack", "fyp", "viral"), search (a specific 3-6 word phrase that finds real examples of this exact format, e.g. "earring stack reveal transition"), recipe (a 3-4 shot plan for an 8-second vertical Reel with the brand's own jewelry as the hero: "Shot 1 (0-2s): ... Cut to Shot 2 ...").
Answer with ONLY a JSON array of 6 objects with exactly those keys.`,
  );
  const raw = text.slice(text.indexOf("["), text.lastIndexOf("]") + 1);
  const trends = z.array(TrendSchema).min(1).max(8).parse(JSON.parse(raw));
  cache = { at: Date.now(), trends, sources };
  return cache;
}
