/** What this user has corrected before, kept in their browser, so the same mistake isn't made twice. */
const KEY = "npb-reel-notes";
export const MAX_NOTES = 8;

export function readNotes(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((n): n is string => typeof n === "string").slice(0, MAX_NOTES) : [];
  } catch {
    return [];
  }
}

/** Newest first; the same note is never kept twice. */
export function addNote(list: string[], note: string): string[] {
  const text = note.replace(/\s+/g, " ").trim().slice(0, 200);
  if (text.length < 4) return list;
  return [text, ...list.filter((n) => n.toLowerCase() !== text.toLowerCase())].slice(0, MAX_NOTES);
}

export function saveNotes(list: string[]): string[] {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Private windows can refuse storage; the note still works for this video.
  }
  return list;
}
