/** Reads who and what a scene's own text shows, so the app never adds a person or jewelry the user didn't write. */

const PERSON = "person|people|models?|wom[ae]n|m[ae]n|girls?|boys?|guys?|lady|ladies|friends?|someone|somebody|customers?";
/** Words that mean a person is really in the picture. */
const THERE = new RegExp(`\\b(?:she|her|hers|he|him|his|they|them|their|${PERSON}|faces?|ears?|earlobes?|lobes?|cheeks?|necks?|hair|shoulders?|lips|eyes?|smil(?:es?|ing)|laugh(?:s|ing)?|wear(?:s|ing)?|worn)\\b`, "i");

/** The text without "no person", "she is not there yet" and "another person's hand": none of these puts a person in the picture. */
function withoutAbsent(text: string): string {
  return text
    .replace(new RegExp(`\\b(?:hands?|fingers?|arms?)\\s+of\\s+(?:(?:an|the|one|some)\\s*)?(?:other\\s+|another\\s+|off-camera\\s+)?(?:${PERSON})(?:\\s+(?:who\\s+(?:is\\s+)?)?(?:films?|filming|behind the camera))?\\b`, "gi"), " hand ")
    .replace(new RegExp(`\\b(?:(?:an|the|one|some)\\s*)?(?:other\\s+|another\\s+|off-camera\\s+)?(?:${PERSON})(?:'s|’s|s')\\s+(?:\\w+\\s+){0,2}?(?:hands?|fingers?|arms?)\\b`, "gi"), " hand ")
    .replace(new RegExp(`\\b(?:no|nobody|without(?:\\s+(?:a|any|the))?|zero)\\s+(?:other\\s+)?(?:${PERSON}|one|faces?)\\b`, "gi"), " ")
    .replace(new RegExp(`\\b(?:the\\s+)?(?:she|he|${PERSON})\\s+(?:(?:is|are|has|have)\\s+)?(?:not|isn['’]?t|aren['’]?t|hasn['’]?t)\\b[^.,;:]*`, "gi"), " ");
}

/** The text says it outright. */
const EMPTY = /\b(?:nobody|no one|no person|no people)\s+(?:(?:else\s+)?(?:is|are|stands)\s+)?(?:there|here|yet|visible|in\s+(?:the\s+|this\s+)?(?:picture|frame|shot|scene|photo))\b/i;

/** True when the scene shows only a hand, or nobody at all, by its own words. */
export function nobodyIn(text: string): boolean {
  if (EMPTY.test(text)) return true;
  const rest = withoutAbsent(text);
  if (THERE.test(rest)) return false;
  return /\b(?:hands?|fingers?|arms?)\b/i.test(rest) || rest !== text || /\bnobody\b/i.test(text);
}

const JEWELRY = /\b(?:earrings?|rings?|necklaces?|bracelets?|pendants?|studs?|hoops?|chokers?|chains?|jewel(?:s|ry|lery)?|pieces?|pair|products?|charms?|brooch(?:es)?)\b/i;

/** True when the scene names the jewelry. */
export function namesJewelry(text: string): boolean {
  return JEWELRY.test(text);
}

/** The scene (from 0) whose frame this scene says it copies, or -1. */
function says(prompts: string[], j: number): number {
  const text = prompts[j] ?? "";
  const m = /same (?:frame|framing|picture|view) as (?:the )?(?:shot |scene )?(\d)/i.exec(text);
  if (m) {
    const k = Number(m[1]) - 1;
    // The number is old when the user deleted scenes above it: a cut goes on from an earlier scene, so take the one before.
    return j && k >= j && /^\s*hard cut/i.test(text) ? j - 1 : k;
  }
  // "Hard cut, same framing" with no number: the reveal pair, so the scene before it.
  return /identical frame|same framing|same frame/i.test(text) ? (j ? j - 1 : 1) : -1;
}

/** The scene that shares scene j's frame, whichever of the two says so; -1 when none does. For a picture that is made again. */
export function framePartner(prompts: string[], j: number): number {
  const k = says(prompts, j);
  return k >= 0 && k < prompts.length && k !== j ? k : prompts.findIndex((_, i) => i !== j && says(prompts, i) === j);
}

/**
 * Which scene's picture scene j is drawn from, so a pair stays identical across the cut; -1 when it has its own frame.
 * `first` is the scene drawn before all others: a scene that `first` copies is drawn from it instead.
 */
export function frameFrom(prompts: string[], j: number, first: number): number {
  const ok = (k: number) => k >= 0 && k < prompts.length && k !== j;
  if (j === first) return -1;
  if (says(prompts, first) === j) return first;
  const k = says(prompts, j);
  return ok(k) ? k : -1;
}
