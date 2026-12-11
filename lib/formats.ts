/**
 * Saved video formats: prompts that are known to be right, picked in one tap instead of re-explained.
 * Built-in ones ship with the app; the user's own are kept on this device. "{piece}" becomes the jewelry type.
 */
export type Format = { id: string; label: string; hint: string; prompt: string; types?: string[]; own?: boolean };

/** Formats that ship with the app. None yet: each brand saves its own. */
export const BUILT_IN_FORMATS: Format[] = [];

const KEY = "nwb-formats";

export function readOwnFormats(): Format[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((f) => f && typeof f.prompt === "string" && typeof f.label === "string") : [];
  } catch {
    return [];
  }
}

export function saveOwnFormat(label: string, prompt: string, piece: string): Format[] {
  // Store with the piece word swapped back to {piece}, so the format works for the next product too.
  const generic = piece ? prompt.replace(new RegExp(`\\b${piece}s?\\b`, "gi"), "{piece}") : prompt;
  const next = [{ id: `own-${Date.now()}`, label: label.slice(0, 40), hint: "Your saved format", prompt: generic, own: true }, ...readOwnFormats()].slice(0, 20);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable: the format still works for this session */
  }
  return next;
}

export function deleteOwnFormat(id: string): Format[] {
  const next = readOwnFormats().filter((f) => f.id !== id);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
  return next;
}

/** The formats that fit these pieces, with {piece} filled in. */
export function formatsFor(types: string[], own: Format[]): Format[] {
  const piece = types.length === 1 ? types[0] : "jewelry";
  return [...BUILT_IN_FORMATS.filter((f) => !f.types || types.every((t) => f.types!.includes(t))), ...own].map((f) => ({
    ...f,
    prompt: f.prompt.replaceAll("{piece}", piece),
  }));
}
