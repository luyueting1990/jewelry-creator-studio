/*
 * How long a necklace is, worked out from heights instead of a guess in words: asked "where does it hang?", the AI called
 * a pendant below the bust "upper chest". Asked to point at heights, it only has to look, and the app compares them.
 */
export const LENGTH_QUESTION = `These photos show a necklace. Find the photo in which a person wears it and its lowest point (the bottom of the pendant, or of the chain when there is no pendant) is visible. In that photo, point at these heights, each as a whole number from 0 (the top edge of the photo) to 1000 (the bottom edge):
"lowest": the very lowest point of the necklace.
"collarbones": the collarbones, where they meet at the base of the throat.
"armpits": where the front of the arms meets the chest.
"bust": the fullest part of the chest, also when clothes cover it. It is lower than the armpits.
"waist": the narrowest part of the body, also when clothes cover it.
Look at each one separately. Use null for a place that is outside the photo. "on" is what is right behind the lowest point: "bare skin", or which part of the clothes (at most 8 words).
Reply JSON {"lowest": 0, "collarbones": 0, "armpits": 0, "bust": 0, "waist": 0, "on": ""}, or {"lowest": null} when no photo shows a person wearing it down to its lowest point.`;

/** Where the necklace ends, in words, from the heights above; empty when they make no sense. */
export function lengthInWords(answer: unknown): string {
  const a = (Array.isArray(answer) ? answer[0] : answer) as Record<string, unknown> | null | undefined;
  const at = (k: string) => (typeof a?.[k] === "number" && Number.isFinite(a[k]) && (a[k] as number) >= 0 && (a[k] as number) <= 1000 ? (a[k] as number) : null);
  const low = at("lowest");
  const body = ["collarbones", "armpits", "bust", "waist"].map(at);
  const seen = body.filter((v): v is number => v !== null);
  // The body goes down in one order. Anything else is a misreading, and no length is better than a wrong one.
  if (low === null || !seen.length || seen.some((v, i) => i > 0 && v <= seen[i - 1])) return "";
  const [collar, armpits, bust, waist] = body;
  const near = collar !== null && armpits !== null ? (armpits - collar) * 0.25 : 15;
  const where =
    waist !== null && low >= waist ? "at the waist or lower"
    : bust !== null && low > bust ? `below the bust${waist === null ? "" : (low - bust) / (waist - bust) < 0.4 ? ", closer to the bust than to the waist" : (low - bust) / (waist - bust) < 0.7 ? ", about halfway down to the waist" : ", just above the waist"}`
    : armpits !== null && low > armpits ? "in the middle of the chest, lower than the armpits and not below the bust"
    : collar !== null && low < collar - near ? "on the throat, above the collarbones"
    : collar !== null && low <= collar + near ? "at the collarbones"
    : armpits !== null && collar !== null ? "on the upper chest, between the collarbones and the armpits"
    : "";
  if (!where) return "";
  const on = typeof a?.on === "string" ? a.on.replace(/\s+/g, " ").replace(/[.\s]+$/, "").trim().slice(0, 80) : "";
  return `${where}${on ? `, lying on ${on.replace(/^(lying )?on /i, "")}` : ""}`;
}

/** The length as it stands in the description the brand can read and correct. */
export const lengthLine = (where: string) => (where ? `Length: its lowest point hangs ${where}.` : "");
export const lengthFrom = (description: string) => description.match(/^\s*Length:\s*([^\n]*?[.!])(?=\s|$)/i)?.[1].trim() ?? "";
