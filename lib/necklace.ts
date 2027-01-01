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
"trunk": the left and the right edge of the trunk (without the arms) just below the armpits, from 0 (the left edge of the photo) to 1000 (the right edge).
Look at each one separately. Use null for a place that is outside the photo. "on" is what is right behind the lowest point: "bare skin", or which part of the clothes (at most 8 words).
Reply JSON {"lowest": 0, "collarbones": 0, "armpits": 0, "bust": 0, "waist": 0, "trunk": [0, 0], "on": ""}, or {"lowest": null} when no photo shows a person wearing it down to its lowest point.`;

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

/** The heights of one photo as parts of its height, and how wide the trunk is as a part of its width; null when they make no sense. */
function heights(answer: unknown) {
  const a = (Array.isArray(answer) ? answer[0] : answer) as Record<string, unknown> | null | undefined;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1000 ? v / 1000 : null);
  const body = ["collarbones", "armpits", "bust", "waist"].map((k) => num(a?.[k]));
  const seen = body.filter((v): v is number => v !== null);
  if (seen.length < 2 || seen.some((v, i) => i > 0 && v <= seen[i - 1])) return null;
  const t = Array.isArray(a?.trunk) ? a.trunk.map(num) : [];
  const wide = t.length === 2 && t[0] !== null && t[1] !== null && t[1] - t[0] > 0.1 ? t[1] - t[0] : null;
  return { low: num(a?.lowest), body, wide };
}

/** True when an answer has enough of the body in it to compare with another photo. */
export const readable = (answer: unknown): boolean => heights(answer) !== null;

/**
 * Where the necklace has to end on the new model (a part of the picture's height), and how much bigger or smaller she is
 * in the picture, so the pendant hangs at the same place on the body and has the same size compared with it. The AI often
 * steps back to show a face: at the same height in the picture the pendant would then hang much too high on the body.
 */
export function onThisBody(photo: unknown, now: unknown): { low: number; scale: number } | null {
  const a = heights(photo), b = heights(now);
  if (!a || !b || a.low === null) return null;
  const pairs = a.body.flatMap((v, i) => (v !== null && b.body[i] !== null ? [[v, b.body[i] as number]] : []));
  if (pairs.length < 2) return null;
  const [p, q] = [pairs[0], pairs[pairs.length - 1]], tall = (q[1] - p[1]) / (q[0] - p[0]);
  let k = pairs.findIndex(([v]) => v >= (a.low as number));
  let low: number;
  if (k === 0) low = p[1] + (a.low - p[0]) * tall;
  else if (k < 0) low = q[1] + (a.low - q[0]) * tall;
  else { const [u, v] = [pairs[k - 1], pairs[k]]; low = u[1] + ((a.low - u[0]) / (v[0] - u[0])) * (v[1] - u[1]); }
  k = a.wide && b.wide ? b.wide / a.wide : tall;
  return low > 0 && low < 0.98 && k > 0.4 && k < 2.5 ? { low, scale: k } : null;
}
