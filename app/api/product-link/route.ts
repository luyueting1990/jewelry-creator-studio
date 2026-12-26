import { checkLimit } from "@/lib/limits";
import { generateJson, hasGeminiKey } from "@/lib/gemini";
import { isSafePublicUrl, readProductPage } from "@/lib/product-link";
import { z } from "zod";

export const maxDuration = 30;

const SIZE_PROMPT = `From this jewelry product listing, find the size of one earring if it is stated.
Return JSON: {"lengthMm": number or null, "widthMm": number or null}. Convert inches or cm to mm. Use null when not stated.`;

/** POST { url } → { title, images: data URLs, lengthMm?, widthMm? } */
export async function POST(request: Request) {
  const limited = checkLimit(request, "light");
  if (limited) return limited;
  const body = z.object({ url: z.string().max(2000) }).safeParse(await request.json().catch(() => null));
  const url = body.success ? isSafePublicUrl(body.data.url.trim()) : null;
  if (!url) return Response.json({ error: "Paste a full product link that starts with https://" }, { status: 400 });

  try {
    const page = await readProductPage(url);
    let size: { lengthMm: number | null; widthMm: number | null } = { lengthMm: null, widthMm: null };
    if (hasGeminiKey() && page.text) {
      size = await generateJson([{ text: `${SIZE_PROMPT}\nTitle: ${page.title}\nText: ${page.text}` }])
        .then((raw) => z.object({ lengthMm: z.number().nullable(), widthMm: z.number().nullable() }).parse(raw))
        .catch(() => size);
    }
    return Response.json({
      title: page.title,
      images: page.images.map((i) => `data:${i.mime};base64,${i.data}`),
      variants: page.variants,
      ...size,
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : "Couldn't read that page";
    return Response.json({ error: `${reason}. Some shops block this; upload the photos instead.` }, { status: 502 });
  }
}
