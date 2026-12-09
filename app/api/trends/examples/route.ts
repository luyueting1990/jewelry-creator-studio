import { checkLimit } from "@/lib/limits";
import { trendExamples } from "@/lib/youtube";

/** GET ?q=earring stack reveal → up to 3 real Shorts with 10k+ views. */
export async function GET(request: Request) {
  const limited = checkLimit(request, "light");
  if (limited) return limited;
  const q = new URL(request.url).searchParams.get("q")?.trim().slice(0, 100);
  if (!q) return Response.json({ examples: [] });
  try {
    return Response.json({ examples: await trendExamples(q) });
  } catch (err) {
    return Response.json({ examples: [], error: err instanceof Error ? err.message : "YouTube lookup failed" });
  }
}
