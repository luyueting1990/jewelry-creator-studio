/** Where each kind of jewelry is worn, or a video may wear an earring as a pendant. */
export const WORN: Record<string, string> = {
  earring: "an earring hanging from her earlobe",
  ring: "a ring on her finger",
  bracelet: "a bracelet on her wrist",
  necklace: "a necklace around her neck",
};

const PIECE = "(?:earrings?|rings?|necklaces?|bracelets?|pieces?|jewel(?:s|ry|lery)|pair|studs?|hoops?|pendants?|chains?)";
const NOT_WORN = new RegExp(
  `\\b(?:hold(?:s|ing)?|pinch(?:es|ing)?|lift(?:s|ing)?|pick(?:s|ing)? up)\\b[^.,;:]{0,40}\\b${PIECE}\\b|\\b${PIECE}\\b[^.,;:]{0,25}\\b(?:held|lying|lies|resting|rests|sits|sitting|placed|(?:in|on) (?:a|the|her|his|one|an open) (?:palm|box|dish|tray|table|stone|velvet|plate))\\b`,
  "i",
);

/** True when the scene shows the jewelry in a hand or lying somewhere, so a photo of it being worn doesn't fit. */
export function heldOrLying(text: string): boolean {
  return NOT_WORN.test(text);
}
