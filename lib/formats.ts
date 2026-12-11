/**
 * Saved video formats: prompts that are known to be right, picked in one tap instead of re-explained.
 * Built-in ones ship with the app; the user's own are kept on this device. "{piece}" becomes the jewelry type.
 */
export type Format = { id: string; label: string; hint: string; prompt: string; types?: string[]; own?: boolean };

export const BUILT_IN_FORMATS: Format[] = [
  {
    id: "hand-reveal",
    label: "Hand reveal",
    hint: "A hand pinches the piece, cut, she's suddenly wearing it",
    types: ["earring"],
    prompt: `0–1.5s: An off-camera hand holds up one {piece} close to the camera, pinched by its bottom tip so it hangs upright as when worn, on an empty street; nobody else in frame. Same framing as shot 2, before she appears.
1.5–3.5s: Hard cut: the model is suddenly there, wearing that one {piece}; the off-camera hand is exactly as in shot 1, still pinching the bottom tip of the {piece} she is wearing. Only one {piece} in the frame.
3.5–8s: The hand lets go, the {piece} swings, and it ends on a close-up of the {piece} on her, her hair tucked back.`,
  },
];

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
