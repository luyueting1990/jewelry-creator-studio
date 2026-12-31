/**
 * A transformation the user wrote into a scene, like "the rose turns into the earring".
 * The app only makes one when the scene's own words ask for it; it never adds one by itself.
 */
export type Change = { from: string; to: string };

const LY = "(?:\\w+ly\\s+)?";
const VERB = new RegExp(
  `\\b(?:(?:(?:is|are|gets?|being|then)\\s+)?${LY}(?:turn(?:s|ing|ed)?|chang(?:es?|ing|ed)|shift(?:s|ing|ed)?|melt(?:s|ing|ed)?|grow(?:s|ing)?|fold(?:s|ing|ed)?)\\s+${LY}into|(?:(?:is|are|gets?|being|then)\\s+)?${LY}(?:transform(?:s|ing|ed)?|morph(?:s|ing|ed)?)\\s+${LY}(?:in)?to|${LY}becom(?:es?|ing))\\s+`,
  "i",
);
const NOT = /\b(?:not|never|no|without|don'?t|doesn'?t|isn'?t|won'?t|nothing)\b[^.;:]{0,24}$/i;
/** People turn into alleys and change into dresses; cameras turn into streets. Those are not transformations. */
const SOMEONE = /\b(?:she|he|they|we|i|you|model|woman|man|girl|boy|person|people|camera|lens|shot|scene|view|cut)$/i;
const LEAD = /^(?:(?:and|then|while|as|when|until|slowly|suddenly|now|finally|here|where|hard cut|cut)\b[:,]?\s*)+/i;
/** "becomes" needs a thing after it: "becomes the earring", not "becomes warmer". */
const THING = /^(?:an?|the|my|your|our|her|his|its|their|this|these|real|@|\w+(?:'s)\b)/i;

const tidy = (s: string) => s.replace(/@/g, "").replace(/\s+/g, " ").replace(/^[\s,–—-]+|[\s,–—-]+$/g, "").trim();

/** What changes into what in one scene, or null when the scene doesn't ask for it. */
export function findChange(text: string): Change | null {
  for (const sentence of text.split(/(?<=[.;!?])\s+|\n/)) {
    const direct = /\btransform(?:s|ing|ation)?\s+(?:from\s+)?(.{2,60}?)\s+(?:in)?to\s+(.{2,80})/i.exec(sentence);
    const m = VERB.exec(sentence);
    let from = "";
    let to = "";
    if (m) {
      const before = sentence.slice(0, m.index);
      if (NOT.test(before)) continue;
      from = tidy(before.split(/[,;:(]|\s(?:and|then|while|until|when)\s/i).pop() ?? "").replace(LEAD, "");
      to = sentence.slice(m.index + m[0].length);
      if (/becom/i.test(m[0]) && !THING.test(to)) continue;
      if (SOMEONE.test(from.replace(/\s+(?:then|slowly|now)$/i, ""))) continue;
      // "A hand holds the rose which turns into…": the thing right before "that/which" is what changes.
      from = from.replace(/\s+(?:that|which)$/i, "");
    } else if (direct && !NOT.test(sentence.slice(0, direct.index))) {
      [, from, to] = direct;
    } else continue;
    to = tidy(to.split(/[,;:.!?()]|\s(?:and|then|while|as|when|until|before|after|in|on|at|by|with|without|right|still|that|which)\s/i)[0] ?? "");
    // Keep the thing itself when the words before it say who holds it: "a hand holds a real rose" → "a real rose".
    from = tidy(from.replace(/^.*\b(?:holds?|holding|shows?|showing|has|with|keeps?|lifts?|raises?)\s+(?:up\s+)?(?=(?:an?|the|her|his|my|your|our|this|one|two)\b)/i, ""));
    if (from.length < 2 || to.length < 2 || from.toLowerCase() === to.toLowerCase()) continue;
    if (/^(?:it|this|that|which)$/i.test(from)) {
      // "A hand holds a rose. It turns into the earring.": look back for the last thing that was named.
      const said = [...text.slice(0, text.indexOf(sentence)).matchAll(/\b(?:an?|the)\s+(?!hand\b|same\b|street\b|camera\b|frame\b)([\w-]+(?:\s+(?!in\b|on\b|at\b|by\b|to\b|with\b|and\b|is\b)[\w-]+)?)/gi)].pop();
      if (said) from = `the ${said[1]}`;
    }
    return { from: from.slice(0, 80), to: to.slice(0, 80) };
  }
  return null;
}

const JEWELRY = /\b(?:earrings?|rings?|necklaces?|bracelets?|pendants?|studs?|hoops?|chokers?|chains?|jewel(?:s|ry|lery)?|pieces?|products?|charms?|brooch(?:es)?)\b/i;

export type Stage = "before" | "middle" | "after";

/** Whether the brand's jewelry is in the picture at this moment of the change. */
export function showsJewelry(change: Change, stage: Stage): boolean {
  const start = JEWELRY.test(change.from);
  const end = JEWELRY.test(change.to);
  if (stage === "before") return start || !end;
  if (stage === "after") return end || !start;
  return true;
}

/** A change needs time to be seen: the shortest such scene, in seconds. */
export const CHANGE_SECONDS = 2;

/** The scene up to the moment something changes; what happens after it is left out. */
export function untilChange(text: string): string {
  const sentences = text.split(/(?<=[.!?])\s+/);
  const k = sentences.findIndex((x) => findChange(x));
  return k < 0 ? text : sentences.slice(0, k + 1).join(" ");
}
