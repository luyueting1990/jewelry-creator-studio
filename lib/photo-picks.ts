import { z } from "zod";

/*
 * A shop page can have twenty photos: the piece alone, worn, from far away, other pieces of the set, other colors.
 * The reader says what each photo shows; the app picks the ones that are best to work with. Nobody has to add them by hand.
 */
export const MAX_PICKS = 4;

export const lookQuestion = (type: string, count: number, title: string, options: string[]) => `These ${count} photos are from one product page of a jewelry shop${title ? ` ("${title}")` : ""}. The seller wants to work with the ${type}. Look at each photo, in order, starting with 0, and say what it shows.
"shows": true when the ${type} itself is clearly visible. A photo with only another piece of the set (for example a ring when the seller wants the bracelet), only packaging or only text: false.
"worn": true when a person wears the ${type} in it.
"whole": true when the complete ${type} is inside the picture, or all of it that can be seen when it is worn.
"box": the smallest box around the ${type} itself (not the hand or the person), as [top, left, bottom, right], each from 0 to 1000. Look closely: a bracelet on a wrist in a photo of the whole arm is small. null when "shows" is false.
"sharp": true when its details are in focus.${options.length > 1 ? `\n"options": the shop sells these options: ${options.map((o) => `"${o}"`).join(", ")}. List every option that includes a ${type} looking like the one in the photo (the same color and version), or [] when you can't tell. An option without a ${type} never fits.` : ""}
Return JSON {"photos": [{"n": 0, "shows": true, "worn": false, "whole": true, "box": [0, 0, 1000, 1000], "sharp": true${options.length > 1 ? ', "options": []' : ""}}, ...]} with one entry for each of the ${count} photos.`;

const yes = (other: boolean) => z.preprocess((v) => (v === "true" ? true : v === "false" ? false : v), z.boolean()).catch(other);
const Look = z.object({
  n: z.coerce.number().int(),
  shows: yes(true),
  worn: yes(false),
  whole: yes(true),
  box: z.array(z.coerce.number().min(0).max(1000)).length(4).nullable().catch(null),
  sharp: yes(true),
  options: z.array(z.string()).catch([]),
});
/** `size`: how much of the photo's width or height the piece takes up, whichever is more, from 0 to 100. */
export type PhotoLook = Omit<z.infer<typeof Look>, "box"> & { size: number };

/** What the reader said, one entry a photo; null when it can't be used. An entry without a number is the photo at that place. */
export function readLooks(answer: unknown, count: number): PhotoLook[] | null {
  const inside = Array.isArray(answer) ? answer : answer && typeof answer === "object" ? Object.values(answer).find(Array.isArray) : null;
  const list = Array.isArray(inside) && inside.length === 1 && Array.isArray((inside[0] as { photos?: unknown } | null)?.photos) ? (inside[0] as { photos: unknown[] }).photos : inside;
  if (!Array.isArray(list)) return null;
  const numbered = list.every((l) => l && typeof l === "object" && Number.isInteger(Number((l as { n?: unknown }).n ?? NaN)));
  const looks = list.flatMap((l, i) => { const r = Look.safeParse(numbered ? l : { ...(l as object), n: i }); if (!r.success || r.data.n < 0 || r.data.n >= count) return []; const { box, ...look } = r.data; return [{ ...look, size: box ? Math.max(0, box[2] - box[0], box[3] - box[1]) / 10 : 0 }]; });
  return new Set(looks.map((l) => l.n)).size >= Math.ceil(count / 2) ? looks : null;
}

/** How good a photo is to work with: in focus, the piece whole and large. */
const good = (l: PhotoLook) => (l.sharp ? 100 : 0) + (l.whole ? 60 : 0) + Math.max(0, Math.min(100, l.size)) * 1.5 - (l.size > 97 ? 30 : 0);

/** The one photo to make a close-up from: the piece on a person, in focus, whole and as large as possible. -1 when nobody wears it in any. */
export function bestWorn(looks: PhotoLook[]): number {
  return looks.filter((l) => l.shows && l.worn).sort((a, b) => good(b) - good(a) || a.n - b.n)[0]?.n ?? -1;
}

/**
 * The best photos for one piece (numbers of the photos): a close-up of it alone first, because that shows its details,
 * then the best of it being worn, because that shows how it sits. `option`: the color or version the seller picked, and
 * `own` the photo the shop itself shows for it.
 */
export function pickPhotos(looks: PhotoLook[], option: string | null = null, own = -1): number[] {
  const plain = (s: string) => s.trim().toLowerCase();
  const fits = looks.filter((l) => l.shows && (!option || l.n === own || l.options.some((o) => plain(o) === plain(option))));
  const unsure = looks.filter((l) => l.shows && option && l.n !== own && !l.options.length);
  const best = (list: PhotoLook[]) => [...list].sort((a, b) => good(b) - good(a) || a.n - b.n).map((l) => l.n);
  const alone = best(fits.filter((l) => !l.worn)), worn = best(fits.filter((l) => l.worn));
  const order = [alone[0], worn[0], worn[1], alone[1], ...alone.slice(2), ...worn.slice(2)];
  const picks = [...new Set(order.filter((n): n is number => n !== undefined))];
  // Only when nothing is known for sure about this color: a photo of an unclear color is better than none.
  if (option && picks.length === 1) picks.push(...best(unsure).filter((n) => !picks.includes(n)).slice(0, 1));
  return picks.slice(0, MAX_PICKS);
}

/** The colors or versions the seller can choose, each with its best photos. Two names with the same photos are one choice. */
export function pickOptions(looks: PhotoLook[] | null, options: { name: string; index: number }[], type: string): { name: string; photos: number[] }[] {
  const out: { name: string; photos: number[] }[] = [];
  for (const o of options) {
    const photos = looks ? pickPhotos(looks, o.name, o.index) : o.index >= 0 ? [o.index] : [];
    if (!photos.length) continue; // an option without this piece, such as only the earrings of a set
    const twin = out.find((q) => q.photos.join() === photos.join());
    if (!twin) out.push({ name: o.name, photos });
    else if (!twin.name.toLowerCase().includes(type) && o.name.toLowerCase().includes(type)) twin.name = o.name;
  }
  return out;
}
