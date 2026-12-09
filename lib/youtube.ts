/**
 * Real example videos for a trend: YouTube Shorts with at least `minViews` views, newest first among
 * the most viewed. Uses the YouTube Data API (free quota). Key: YOUTUBE_API_KEY, or the Gemini key
 * when the YouTube Data API is enabled in the same Google Cloud project.
 */
export type Example = { id: string; title: string; channel: string; views: number; thumb: string; url: string };

const API = "https://www.googleapis.com/youtube/v3";
const cache = new Map<string, { at: number; list: Example[] }>();
const TTL = 12 * 60 * 60 * 1000;

function key(): string | undefined {
  return process.env.YOUTUBE_API_KEY ?? process.env.GEMINI_API_KEY;
}

export async function trendExamples(query: string, minViews = 10_000): Promise<Example[]> {
  const k = key();
  if (!k) return [];
  const hit = cache.get(query);
  if (hit && Date.now() - hit.at < TTL) return hit.list;
  const since = new Date(Date.now() - 90 * 24 * 3600 * 1000).toISOString();
  const search = new URL(`${API}/search`);
  search.search = new URLSearchParams({
    part: "snippet",
    q: `${query} #shorts`,
    type: "video",
    videoDuration: "short",
    order: "viewCount",
    publishedAfter: since,
    maxResults: "12",
    safeSearch: "strict",
    key: k,
  }).toString();
  const s = await fetch(search);
  const sj = (await s.json()) as { items?: { id?: { videoId?: string } }[]; error?: { message?: string } };
  if (!s.ok) throw new Error(sj.error?.message ?? `YouTube error ${s.status}`);
  const ids = (sj.items ?? []).map((i) => i.id?.videoId).filter(Boolean) as string[];
  if (!ids.length) return [];
  const v = await fetch(`${API}/videos?part=snippet,statistics&id=${ids.join(",")}&key=${k}`);
  const vj = (await v.json()) as {
    items?: { id: string; snippet: { title: string; channelTitle: string; thumbnails: Record<string, { url: string }> }; statistics: { viewCount?: string } }[];
  };
  const list = (vj.items ?? [])
    .map((i) => ({
      id: i.id,
      title: i.snippet.title,
      channel: i.snippet.channelTitle,
      views: Number(i.statistics.viewCount ?? 0),
      thumb: i.snippet.thumbnails.high?.url ?? i.snippet.thumbnails.medium?.url ?? i.snippet.thumbnails.default?.url ?? "",
      url: `https://www.youtube.com/shorts/${i.id}`,
    }))
    .filter((e) => e.views >= minViews)
    // Keep only videos that are actually about jewelry (search engines drift: bunnies, makeup, pranks).
    .filter((e) => /jewel|earring|ring|necklace|bracelet|charm|chain|pendant|hoop|stud|piercing|gold|silver|stack/i.test(e.title))
    .sort((a, b) => b.views - a.views)
    .slice(0, 3);
  cache.set(query, { at: Date.now(), list });
  return list;
}
