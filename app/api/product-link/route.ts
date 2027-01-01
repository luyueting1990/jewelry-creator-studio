import sharp from "sharp";
import { currentUserIsOwner } from "@/lib/credits";
import { checkLimit } from "@/lib/limits";
import { JewelryTypeSchema } from "@/lib/brief";
import { askBoth, generateJson, hasGeminiKey } from "@/lib/gemini";
import { MAX_PICKS, lookQuestion, pickOptions, pickPhotos, readLooks, type PhotoLook } from "@/lib/photo-picks";
import { isSafePublicUrl, readProductPage, type ProductPage } from "@/lib/product-link";
import { z } from "zod";

export const maxDuration = 60;

const SIZE_PROMPT = `From this jewelry product listing, find the size of one earring if it is stated.
Return JSON: {"lengthMm": number or null, "widthMm": number or null}. Convert inches or cm to mm. Use null when not stated.`;

/** Looks at small copies of all photos and says what each shows; no looks when the readers are busy, and why. */
async function look(page: ProductPage, type: string): Promise<{ looks: PhotoLook[] | null; why: string }> {
  if (!hasGeminiKey() || page.images.length < 2) return { looks: null, why: "nothing to choose" };
  const small = await Promise.all(
    page.images.map((i) => sharp(Buffer.from(i.data, "base64")).rotate().resize(512, 512, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#fff" }).jpeg({ quality: 80 }).toBuffer().catch(() => null)),
  );
  const there = small.flatMap((b, n) => (b ? [{ b, n }] : []));
  const parts = [...there.flatMap(({ b }, k) => [{ text: `Photo ${k}:` }, { inline_data: { mime_type: "image/jpeg", data: b.toString("base64") } }]), { text: lookQuestion(type, there.length, page.title, page.variants.map((v) => v.name)) }];
  const { value, why } = await askBoth(parts, (a) => readLooks(a, there.length));
  return { looks: value?.map((l) => ({ ...l, n: there[l.n].n })) ?? null, why };
}

/** The photos as data URLs, together small enough to send in one answer. */
async function pack(images: ProductPage["images"]): Promise<string[]> {
  for (const [side, quality] of [[2000, 92], [1600, 90], [1400, 86], [1100, 82]] as const) {
    const all = await Promise.all(
      images.map(async (i) => {
        const buf = Buffer.from(i.data, "base64");
        const out = await sharp(buf).rotate().resize(side, side, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#fff" }).jpeg({ quality }).toBuffer().catch(() => null);
        // A photo that is small already stays exactly as the shop has it.
        return out && (out.byteLength < buf.byteLength || !/jpe?g|png|webp/.test(i.mime)) ? `data:image/jpeg;base64,${out.toString("base64")}` : `data:${i.mime};base64,${i.data}`;
      }),
    );
    if (all.reduce((t, u) => t + u.length, 0) < 4_000_000 || side === 1100) return all;
  }
  return [];
}

/** POST { url, type? } → { title, images: data URLs, photos, variants, found, lengthMm?, widthMm? } */
export async function POST(request: Request) {
  const limited = checkLimit(request, "light");
  if (limited) return limited;
  const body = z.object({ url: z.string().max(2000), type: JewelryTypeSchema.catch("earring").default("earring") }).safeParse(await request.json().catch(() => null));
  const url = body.success ? isSafePublicUrl(body.data.url.trim()) : null;
  if (!body.success || !url) return Response.json({ error: "Paste a full product link that starts with https://" }, { status: 400 });

  try {
    const page = await readProductPage(url);
    const nothing: { lengthMm: number | null; widthMm: number | null } = { lengthMm: null, widthMm: null };
    const [size, { looks, why }] = await Promise.all([
      hasGeminiKey() && page.text
        ? generateJson([{ text: `${SIZE_PROMPT}\nTitle: ${page.title}\nText: ${page.text}` }])
            .then((raw) => z.object({ lengthMm: z.number().nullable(), widthMm: z.number().nullable() }).parse(raw))
            .catch(() => nothing)
        : nothing,
      look(page, body.data.type),
    ]);
    // Without the reader: the first photos, or the one photo the shop shows for each color.
    const first = page.images.map((_, i) => i).slice(0, MAX_PICKS);
    const photos = looks ? pickPhotos(looks) : first;
    const options = pickOptions(looks, page.variants, body.data.type), variants = options.length > 1 ? options : [];
    const used = [...new Set([...(variants.length ? [] : photos.length ? photos : first), ...variants.flatMap((v) => v.photos)])];
    const at = (n: number) => used.indexOf(n);
    return Response.json({
      title: page.title,
      images: await pack(used.map((n) => page.images[n])),
      photos: (photos.length ? photos : first).map(at).filter((n) => n >= 0),
      variants: variants.map((v) => ({ name: v.name, photos: v.photos.map(at) })),
      found: page.images.length,
      picked: Boolean(looks),
      ...((await currentUserIsOwner().catch(() => false)) ? { why, looks } : {}), // for the owner: what the readers said
      ...size,
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : "Couldn't read that page";
    return Response.json({ error: `${reason}. Some shops block this; upload the photos instead.` }, { status: 502 });
  }
}
