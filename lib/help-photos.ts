/**
 * Help photos: extra reference pictures (a place, a flower, a prop) the user names and mentions in the prompt.
 * A photo is only used in the scenes whose text mentions it: "a hand holds @rose", or "use the rose photo".
 */
export const MAX_HELP_PHOTOS = 4;
export const MAX_HELP_NAME = 24;

const TOKEN = /@([\p{L}\p{N}_-]+)/gu;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** "Living Room!" → "living-room": one word that can follow an @. */
export function cleanName(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/^@+/, "")
    .replace(/\s+/g, "-")
    .replace(/[^\p{L}\p{N}_-]/gu, "")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_HELP_NAME);
}

/** A free name: the wanted one, or it with a number when another photo already has it. */
export function freeName(wanted: string, taken: string[]): string {
  const base = cleanName(wanted) || "photo";
  if (base !== "photo" && !taken.includes(base)) return base;
  for (let n = base === "photo" ? 1 : 2; ; n++) if (!taken.includes(`${base}${n}`)) return `${base}${n}`;
}

/** Names a photo after its file when the file has a real name ("rose.jpg"), not a camera number. */
export function nameFromFile(file: string, taken: string[]): string {
  const word = file.replace(/\.\w+$/, "").trim();
  const camera = /^(img|dsc|pxl|mvi|photo|image|picture|pic|screenshot|screen|whatsapp|unnamed|download)/i.test(word);
  return freeName(!camera && /^[\p{L}][\p{L} _-]{1,20}$/u.test(word) ? word : "photo", taken);
}

/** True when the text mentions the photo: "@rose" or "rose photo". */
export function mentions(text: string, name: string): boolean {
  if (!name) return false;
  for (const m of text.matchAll(TOKEN)) if (m[1].toLowerCase() === name) return true;
  return new RegExp(`(^|[^\\p{L}\\p{N}_@-])${escape(name)}\\s+(photo|picture|image|pic)(?![\\p{L}])`, "iu").test(text);
}

/** The @names in the text that no photo has. */
export function unknownMentions(text: string, names: string[]): string[] {
  return [...new Set([...text.matchAll(TOKEN)].map((m) => m[1].toLowerCase()))].filter((n) => !names.includes(n));
}

/** The text without the @ signs, for places that don't get the photos (filming, movement). */
export function plainText(text: string): string {
  return text.replace(TOKEN, "$1");
}

/** The text for the picture AI: each mention points at its photo. */
export function pointAtPhotos(text: string, names: string[]): string {
  return text.replace(TOKEN, (_, n: string) => (names.includes(n.toLowerCase()) ? `${n} (exactly as in HELP PHOTO "${n.toLowerCase()}")` : n));
}

/** Keeps the text pointing at a photo after it is renamed. */
export function renameMentions(text: string, from: string, to: string): string {
  return text.replace(TOKEN, (all, n: string) => (n.toLowerCase() === from ? `@${to}` : all));
}
