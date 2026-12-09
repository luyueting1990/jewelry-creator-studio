import { checkLimit } from "@/lib/limits";
import { hasGeminiKey } from "@/lib/gemini";
import { weeklyTrends } from "@/lib/weekly-trends";

export const maxDuration = 120;

/** GET → this week's AI-picked jewelry Reel trends. */
export async function GET(request: Request) {
  const limited = checkLimit(request, "light");
  if (limited) return limited;
  if (!hasGeminiKey()) return Response.json({ trends: [], sources: [] });
  try {
    return Response.json(await weeklyTrends());
  } catch (err) {
    return Response.json({ error: `Couldn't load trends: ${err instanceof Error ? err.message : "unknown error"}` }, { status: 502 });
  }
}
