import { createHash } from "node:crypto";
import sharp from "sharp";
import { JEWELRY, type JewelryType } from "./brief";
import { generateJson, type Part } from "./gemini";

/**
 * Product photos usually show the jewelry tiny (worn, seen from far away), and the picture AI then guesses the
 * details. These helpers find the piece in each photo, put the photos that show it largest first, and hand the AI
 * zoomed-in crops for the design plus one crop with the whole ear (or hand, neck, wrist) for the true size.
 */

/** A box from Gemini: [ymin, xmin, ymax, xmax], each 0–1000. */
export type Box = [number, number, number, number];
export type Spot = { piece: Box | null; body: Box | null; option: string | null };
export type Size = { w: number; h: number };
type Photo = { mime: string; data: string };

const ZOOMS = 2; // zoomed crops per piece
const LONG_SIDE = 1280;

function box(raw: unknown): Box | null {
  if (!Array.isArray(raw) || raw.length !== 4 || raw.some((n) => typeof n !== "number" || !Number.isFinite(n))) return null;
  const [y0, x0, y1, x1] = (raw as number[]).map((n) => Math.min(1000, Math.max(0, n)));
  return y1 - y0 >= 5 && x1 - x0 >= 5 ? [y0, x0, y1, x1] : null;
}

/** Reads the model's answer into one spot per photo; anything unclear becomes null. */
export function parseSpots(raw: unknown, count: number, options: string[] = []): Spot[] {
  const list = Array.isArray(raw) ? raw : ((raw as { photos?: unknown } | null)?.photos ?? []);
  const spots: Spot[] = Array.from({ length: count }, () => ({ piece: null, body: null, option: null }));
  if (!Array.isArray(list)) return spots;
  for (const item of list as { photo?: unknown; piece?: unknown; body?: unknown; option?: unknown }[]) {
    const i = Number(item?.photo);
    if (!Number.isInteger(i) || i < 0 || i >= count) continue;
    const option = options.find((o) => o.toLowerCase() === String(item.option ?? "").trim().toLowerCase()) ?? null;
    spots[i] = { piece: box(item.piece), body: box(item.body), option };
  }
  return spots;
}

/** How many real pixels tall or wide (the longer side) the piece is in a photo. */
export function pieceSize(piece: Box | null, size: Size): number {
  if (!piece) return 0;
  return Math.max(((piece[2] - piece[0]) / 1000) * size.h, ((piece[3] - piece[1]) / 1000) * size.w);
}

/** Photo numbers with the largest view of the piece first; photos where it wasn't found keep their order at the end. */
export function closestFirst(spots: Spot[], sizes: Size[]): number[] {
  return spots.map((s, i) => ({ i, px: pieceSize(s.piece, sizes[i]) })).sort((a, b) => b.px - a.px || a.i - b.i).map((x) => x.i);
}

/** Pixel area around one or two boxes with a margin, kept inside the photo and never thinner than half its height. */
export function cropArea(boxes: Box[], size: Size, margin: number) {
  const x0 = (Math.min(...boxes.map((b) => b[1])) / 1000) * size.w, x1 = (Math.max(...boxes.map((b) => b[3])) / 1000) * size.w;
  const y0 = (Math.min(...boxes.map((b) => b[0])) / 1000) * size.h, y1 = (Math.max(...boxes.map((b) => b[2])) / 1000) * size.h;
  const long = Math.max(x1 - x0, y1 - y0);
  const w = Math.min(size.w, Math.round(Math.max(x1 - x0 + long * margin * 2, (y1 - y0) * 0.55)));
  const h = Math.min(size.h, Math.round(Math.max(y1 - y0 + long * margin * 2, (x1 - x0) * 0.55)));
  const left = Math.round(Math.min(size.w - w, Math.max(0, (x0 + x1 - w) / 2)));
  const top = Math.round(Math.min(size.h - h, Math.max(0, (y0 + y1 - h) / 2)));
  return { left, top, width: w, height: h };
}

/**
 * Groups photos by the option (color, metal…) they show. A photo the shop itself attached to an option belongs to
 * that option. Options with no photo are left out; with fewer than two groups there is nothing to choose.
 */
export function groupByOption(options: { name: string; photo: number | null }[], spots: Spot[], order: number[]) {
  const names = [...new Set(options.map((o) => o.name))];
  const owner = spots.map((s) => s.option);
  for (const o of options) if (o.photo !== null && o.photo >= 0) owner[o.photo] = o.name;
  return names.map((name) => ({ name, photos: order.filter((i) => owner[i] === name) })).filter((g) => g.photos.length);
}

async function load(p: Photo): Promise<{ buf: Buffer; size: Size }> {
  const buf = await sharp(Buffer.from(p.data, "base64")).rotate().toBuffer();
  const { width: w = 0, height: h = 0 } = await sharp(buf).metadata();
  return { buf, size: { w, h } };
}

const jpeg = (b: Buffer): Part => ({ inline_data: { mime_type: "image/jpeg", data: b.toString("base64") } });

/** Asks the free text model where the piece is in each photo (and which option it shows, if there are options). */
async function findSpots(type: JewelryType, photos: { buf: Buffer }[], options: string[]): Promise<Spot[]> {
  const body = JEWELRY[type].body;
  const parts: Part[] = [];
  for (const [i, p] of photos.entries()) {
    parts.push({ text: `PHOTO ${i}:` }, jpeg(await sharp(p.buf).resize(1024, 1024, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer()));
  }
  parts.push({
    text: `Product photos of one ${type}. For every photo find:
"piece": the box around the WHOLE ${type}, with every part that belongs to it (parts in front of, behind and hanging below the ${body}). If two are visible, box only the one shown larger. null if it isn't visible.
"body": the box around the whole ${body} it is worn on, or null if it isn't worn or the ${body} is cut off.
${options.length ? `"option": which of these the ${type} in this photo is: ${JSON.stringify(options)}. Copy the name exactly. null if the photo can't tell them apart (for example sizes).` : ""}
Boxes are [ymin, xmin, ymax, xmax] from 0 to 1000 within that photo.
Reply JSON: {"photos":[{"photo":0,"piece":[…]|null,"body":[…]|null${options.length ? `,"option":"…"|null` : ""}}]} with one entry per photo.`,
  });
  return parseSpots(await generateJson(parts, { temperature: 0 }), photos.length, options);
}

/** For product links: which photos show which option, closest view first. Never throws; falls back to the shop's order. */
export async function sortProductPhotos(type: JewelryType, photos: Photo[], options: { name: string; photo: number | null }[]) {
  const names = [...new Set(options.map((o) => o.name))];
  const shopOrder = photos.map((_, i) => i);
  try {
    const loaded = await Promise.all(photos.map(load));
    const spots = await findSpots(type, loaded, names.length > 1 ? names : []);
    const order = closestFirst(spots, loaded.map((l) => l.size));
    return { order, groups: groupByOption(options, spots, order) };
  } catch (e) {
    console.warn("sortProductPhotos:", e instanceof Error ? e.message : e);
    return { order: shopOrder, groups: groupByOption(options, photos.map(() => ({ piece: null, body: null, option: null })), shopOrder) };
  }
}

const cache = new Map<string, Promise<Part[]>>();

/**
 * The pictures (with short labels) that show the AI one piece: clean cutouts as they are, then zoomed crops of the
 * closest photos, then one photo for the true size. If the piece can't be found, the photos go in unchanged.
 */
export function pieceReferences(type: JewelryType, photos: File[]): Promise<Part[]> {
  return (async () => {
    const data = await Promise.all(photos.map(async (f) => ({ mime: f.type || "image/jpeg", data: Buffer.from(await f.arrayBuffer()).toString("base64"), clean: f.name.includes("-clean") })));
    const key = createHash("sha1").update(type + data.map((d) => d.data).join("|")).digest("hex");
    let job = cache.get(key);
    if (!job) {
      if (cache.size > 30) cache.clear();
      job = build(type, data);
      cache.set(key, job);
    }
    return job;
  })();
}

async function build(type: JewelryType, photos: (Photo & { clean: boolean })[]): Promise<Part[]> {
  const plain: Part[] = photos.map((p) => ({ inline_data: { mime_type: p.mime, data: p.data } }));
  const worn = photos.filter((p) => !p.clean);
  if (!worn.length) return plain;
  try {
    const body = JEWELRY[type].body;
    const loaded = await Promise.all(worn.map(load));
    const spots = await findSpots(type, loaded, []);
    const order = closestFirst(spots, loaded.map((l) => l.size)).filter((i) => spots[i].piece);
    if (!order.length) return plain;
    const crop = async (i: number, boxes: Box[], margin: number) =>
      jpeg(await sharp(loaded[i].buf).extract(cropArea(boxes, loaded[i].size, margin)).resize(LONG_SIDE, LONG_SIDE, { fit: "inside", kernel: "lanczos3" }).jpeg({ quality: 93 }).toBuffer());

    const parts: Part[] = [];
    const clean = plain.filter((_, i) => photos[i].clean);
    if (clean.length) parts.push({ text: `The ${type} alone, cut out:` }, ...clean);
    parts.push({ text: `Zoomed in on the real ${type}. Copy its design from here, every part and line:` });
    for (const i of order.slice(0, ZOOMS)) parts.push(await crop(i, [spots[i].piece!], 0.25));

    const sized = order.find((i) => spots[i].body);
    if (sized !== undefined) {
      const p = spots[sized].piece!, b = spots[sized].body!;
      const pct = Math.round(((p[2] - p[0]) / (b[2] - b[0])) * 100);
      // Only an ear is upright next to its earring in nearly every photo, so only there a height ratio means something.
      const measured = type === "earring" && pct >= 5 && pct <= 400
        ? ` Measured here: from its top to its lowest point the earring is ${pct}% of the ear's height. Keep that ratio, don't make it bigger.`
        : "";
      parts.push({ text: `TRUE SIZE next to the whole ${body}. Use this one for size and for how it is worn:${measured}` }, await crop(sized, [p, b], 0.12));
    }
    return parts;
  } catch (e) {
    console.warn("pieceReferences:", e instanceof Error ? e.message : e);
    return plain;
  }
}
