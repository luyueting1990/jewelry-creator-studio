/** Finds which scenes a user means when they say what to revise: "scene 2", "scenes 1 and 3", "at 4 seconds", "the ending". */

const ORDER = ["first", "second", "third", "fourth", "fifth", "sixth"];
const WORDS = ["one", "two", "three", "four", "five", "six"];
const NUM = `(?:[1-6]|${WORDS.join("|")})`;
const value = (s: string) => (WORDS.includes(s.toLowerCase()) ? WORDS.indexOf(s.toLowerCase()) + 1 : Number(s));

/** When each scene starts in the finished video. */
export function sceneTimes(shots: { seconds: number }[]): { start: number; end: number }[] {
  let at = 0;
  return shots.map((s) => {
    const start = Math.round(at * 100) / 100;
    at += s.seconds;
    return { start, end: Math.round(at * 100) / 100 };
  });
}

/** The scenes (from 0) the text names, in order; empty when it names none. */
export function namedParts(text: string, shots: { seconds: number }[]): number[] {
  const n = shots.length;
  const found = new Set<number>();
  const add = (i: number) => i >= 0 && i < n && found.add(i);
  const t = text.toLowerCase();
  if (/\b(?:whole|entire|full)\s+(?:video|reel|thing|clip)\b|\b(?:every|all)\s+(?:the\s+)?(?:scenes?|shots?|parts?)\b|\beverything\b/.test(t)) return shots.map((_, i) => i);
  // "scene 2", "scenes 1 and 3", "shots 2-4", "pic 3"
  for (const m of t.matchAll(new RegExp(`\\b(?:scenes?|shots?|parts?|clips?|pics?|pictures?|lines?)\\s*#?\\s*(${NUM}(?:\\s*(?:,|and|&|\\+|to|-|–|or)\\s*(?:and\\s+)?${NUM}\\b(?!\\s*(?:s\\b|sec)))*)`, "g"))) {
    const range = new RegExp(`^(${NUM})\\s*(?:to|-|–)\\s*(${NUM})$`).exec(m[1].trim());
    if (range) for (let i = value(range[1]); i <= value(range[2]); i++) add(i - 1);
    else for (const k of m[1].matchAll(new RegExp(NUM, "g"))) add(value(k[0]) - 1);
  }
  ORDER.forEach((word, i) => new RegExp(`\\b${word}\\s+(?:scene|shot|part|clip|pic|picture)\\b`).test(t) && add(i));
  if (/\b(?:last|final)\s+(?:scene|shot|part|clip|pic|picture)\b|\b(?:the\s+)?(?:ending|end of (?:the )?(?:video|reel))\b|\bat the end\b/.test(t)) add(n - 1);
  if (/\b(?:the\s+)?(?:beginning|opening|intro)\b|\bstart of (?:the )?(?:video|reel)\b|\bat the start\b/.test(t)) add(0);
  // "at 4 seconds", "from 2 to 3.5s", "0:03", "second 3"
  const times = sceneTimes(shots);
  const at = (sec: number) => times.findIndex((x, i) => sec >= x.start && (sec < x.end || (i === n - 1 && sec <= x.end + 0.5)));
  const span = (a: number, b: number) => times.forEach((x, i) => x.start < b - 0.05 && x.end > a + 0.05 && add(i));
  let rest = t;
  for (const m of t.matchAll(/(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds?)?\s*(?:to|-|–)\s*(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds?)\b/g)) {
    span(Number(m[1]), Number(m[2]));
    rest = rest.replace(m[0], " ");
  }
  for (const m of rest.matchAll(/\b0?0:(\d{2})\b|\b(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds?)\b(?!\s+(?:long|longer|shorter|more|less|earlier|later))|\bsecond\s+(\d+)\b/g)) add(at(Number(m[1] ?? m[2] ?? m[3])));
  return [...found].sort((a, b) => a - b);
}

/** "Scene 2 (0.7–1.5s)" */
export function partLabel(i: number, shots: { seconds: number }[]): string {
  const { start, end } = sceneTimes(shots)[i];
  return `Scene ${i + 1} (${Math.round(start * 10) / 10}–${Math.round(end * 10) / 10}s)`;
}

/** The change itself without "Scene 3:" in front, because the scenes that are filmed again are counted from 1. */
export function withoutPart(note: string): string {
  const rest = note.replace(new RegExp(`^\\s*(?:in|on|for|at)?\\s*(?:the\\s+)?(?:(?:scenes?|shots?|parts?|clips?|pics?|pictures?)\\s*#?\\s*${NUM}(?:\\s*(?:,|and|&|to|-|–)\\s*${NUM})*|(?:${ORDER.join("|")}|last|final)\\s+(?:scene|shot|part|clip)|\\d+(?:\\.\\d+)?\\s*(?:s|sec|seconds?))\\s*[:,–—-]\\s*`, "i"), "").trim();
  return rest || note.trim();
}
