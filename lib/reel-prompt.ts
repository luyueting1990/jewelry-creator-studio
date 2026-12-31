export type PromptShot = { prompt: string; seconds: number; start: number };

/**
 * Parses an edited Reel prompt into shots, one per line: "0–1.5s: action".
 * Also accepts "0-1.5s", "0 - 1.5 s -", "1. 0–1.5s: ...". A line without timing joins the shot above it.
 */
export function parseReelPrompt(text: string): PromptShot[] {
  const shots: PromptShot[] = [];
  for (const line of text.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const m = line.match(/^(?:\d+[.)]\s+)?(\d+(?:\.\d+)?)\s*s?\s*[–—-]\s*(\d+(?:\.\d+)?)\s*s?\s*[:\-–]?\s*(.+)$/);
    if (m) {
      const start = Number(m[1]);
      const end = Number(m[2]);
      if (end > start) shots.push({ start, seconds: Math.round((end - start) * 100) / 100, prompt: m[3].trim() });
    } else if (shots.length) {
      shots[shots.length - 1].prompt += ` ${line}`;
    }
  }
  return shots.slice(0, 6);
}
