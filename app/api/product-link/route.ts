import { checkLimit } from "@/lib/limits";
import { generateJson, hasGeminiKey } from "@/lib/gemini";
import { isSafePublicUrl, readProductPage } from "@/lib/product-link";
import { JewelryTypeSchema } from "@/lib/brief";
import { sortProductPhotos } from "@/lib/piece-photos";
import { z } from "zod";

export const maxDuration = 60;

const SIZE_PROMPT = `From this jewelry product listing, find the size of one earring if it is stated.
Return JSON: {"lengthMm": number or null, "widthMm": number or null}. Convert inches or cm to mm. Use null when not stated.`;

/**
 * POST { url, type? } → { title, images: data URLs, lengthMm?, widthMm?, order, variants }. `order` lists the photos that
 * show the piece largest first; `variants` does the same per option, starting with the one the link points to.
 */
export async function POST(request: Request) {
  const limited = checkLimit(request, "light");
  if (limited) return limited;
  const body = z.object({ url: z.string().max(2000), type: JewelryTypeSchema.catch("earring").default("earring") }).safeParse(await request.json().catch(() => null));
  const url = body.success ? isSafePublicUrl(body.data.url.trim()) : null;
  if (!url) return Response.json({ error: "Paste a full product link that starts with https://" }, { status: 400 });

  try {
    const page = await readProductPage(url);
    let size: { lengthMm: number | null; widthMm: number | null } = { lengthMm: null, widthMm: null };
    const sorting = hasGeminiKey() ? sortProductPhotos(body.data!.type, page.images, page.options) : null;
    if (hasGeminiKey() && page.text) {
      size = await generateJson([{ text: `${SIZE_PROMPT}\nTitle: ${page.title}\nText: ${page.text}` }])
        .then((raw) => z.object({ lengthMm: z.number().nullable(), widthMm: z.number().nullable() }).parse(raw))
        .catch(() => size);
    }
    const sorted = await sorting;
    const groups = sorted?.groups ?? [];
    const order = sorted?.order ?? page.images.map((_, i) => i);
    const first = groups.find((g) => g.name === page.linked) ?? groups[0];
    return Response.json({
      title: page.title,
      images: page.images.map((i) => `data:${i.mime};base64,${i.data}`),
      // If the linked color has no photo we could match, at least leave out photos of the other colors.
      order: first?.name === page.linked || !page.linked ? order : order.filter((i) => !page.options.some((o) => o.photo === i && o.name !== page.linked)),
      variants: groups.length > 1 ? [first, ...groups.filter((g) => g !== first)] : [],
      ...size,
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : "Couldn't read that page";
    return Response.json({ error: `${reason}. Some shops block this; upload the photos instead.` }, { status: 502 });
  }
}
