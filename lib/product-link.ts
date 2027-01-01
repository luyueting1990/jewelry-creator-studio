/**
 * Reads a public product page (Shopify, Etsy, any shop with Open Graph tags) and returns its
 * main images and text. Runs on the server so the browser isn't blocked by CORS.
 */

const MAX_IMAGES = 24; // every photo of almost any product page; the best ones are picked afterwards
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const UA = "Mozilla/5.0 (compatible; JewelryCreatorStudio/1.0)";

/** Blocks localhost and private network addresses so the server can't be used to probe them. */
export function isSafePublicUrl(raw: string): URL | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    /^(127|10|0)\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^169\.254\./.test(host) ||
    host.includes(":") // IPv6 literals
  ) {
    return null;
  }
  return url;
}

function metaAll(html: string, key: string): string[] {
  const out: string[] = [];
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]*>`, "gi");
  for (const tag of html.match(re) ?? []) {
    const m = /content=["']([^"']+)["']/i.exec(tag);
    if (m) out.push(m[1].replace(/&amp;/g, "&"));
  }
  return out;
}

type Found = { title: string; text: string; images: string[]; variants: { name: string; image: string }[]; names: string[] };

const abs = (i: string) => (i.startsWith("//") ? `https:${i}` : i);

async function shopifyImages(url: URL): Promise<Found | null> {
  if (!/\/products\//.test(url.pathname)) return null;
  const jsonUrl = new URL(url.pathname.replace(/\/$/, "") + ".js", url.origin);
  const res = await fetch(jsonUrl, { headers: { "User-Agent": UA } }).catch(() => null);
  if (!res?.ok) return null;
  const p = (await res.json().catch(() => null)) as {
    title?: string;
    description?: string;
    images?: string[];
    variants?: { title?: string; featured_image?: { src?: string } | null }[];
  } | null;
  if (!p?.images?.length) return null;
  return {
    title: p.title ?? "",
    text: (p.description ?? "").replace(/<[^>]+>/g, " "),
    images: p.images.map(abs),
    // Color (or style) options that have their own photo, e.g. "Gold", "Silver".
    variants: (p.variants ?? [])
      .filter((v) => v.title && v.featured_image?.src)
      .map((v) => ({ name: v.title as string, image: abs(v.featured_image!.src as string) })),
    names: (p.variants ?? []).flatMap((v) => (v.title ? [v.title] : [])),
  };
}

export type ProductPage = {
  title: string;
  text: string;
  images: { mime: string; data: string }[];
  /** Colors or versions; `index` points at the photo the shop shows for it in `images`, or -1 when it has none. */
  variants: { name: string; index: number }[];
};

export async function readProductPage(url: URL): Promise<ProductPage> {
  let found = await shopifyImages(url);
  if (!found) {
    const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html" }, redirect: "follow" });
    if (!res.ok) throw new Error(`The shop answered ${res.status}`);
    const html = (await res.text()).slice(0, 2_000_000);
    const images = [...metaAll(html, "og:image"), ...metaAll(html, "twitter:image")];
    const title = metaAll(html, "og:title")[0] ?? /<title>([^<]*)<\/title>/i.exec(html)?.[1] ?? "";
    const text = [metaAll(html, "og:description")[0] ?? "", metaAll(html, "description")[0] ?? ""].join(" ");
    found = { title, text, images, variants: [], names: [] };
  }

  // One option per distinct photo (sizes of the same color share a photo).
  const seen = new Set<string>();
  const options = found.variants.filter((v) => !seen.has(v.image) && seen.add(v.image));
  const unique = [...new Set([...options.map((v) => v.image), ...found.images])]
    .map((i) => new URL(i, url).toString())
    .slice(0, MAX_IMAGES);
  if (!unique.length) throw new Error("No product photos found on that page");

  const got = await Promise.all(
    unique.map(async (src) => {
      const safe = isSafePublicUrl(src);
      if (!safe) return null;
      // Shopify makes any size itself: 2000 pixels keep every detail, and twenty photos still load quickly.
      if (safe.hostname === "cdn.shopify.com" || safe.pathname.includes("/cdn/shop/")) safe.searchParams.set("width", "2000");
      const res = await fetch(safe, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(12_000) }).catch(() => null);
      const mime = res?.headers.get("content-type")?.split(";")[0] ?? "";
      if (!res?.ok || !mime.startsWith("image/")) return null;
      const buf = await res.arrayBuffer().then((b) => Buffer.from(b)).catch(() => null);
      return buf && buf.byteLength <= MAX_IMAGE_BYTES ? { src, mime, data: buf.toString("base64") } : null;
    }),
  );
  const images: ProductPage["images"] = [];
  const indexOf = new Map<string, number>();
  for (const g of got) if (g) { indexOf.set(g.src, images.length); images.push({ mime: g.mime, data: g.data }); }
  if (!images.length) throw new Error("Couldn't download the product photos");
  const named = options
    .map((v) => ({ name: v.name.split(" / ")[0], index: indexOf.get(new URL(v.image, url).toString()) ?? -1 }))
    .filter((v) => v.index >= 0);
  // A shop often gives only some versions their own photo ("Set in Gold") and the others none ("Bracelet in Gold").
  const more = named.length ? [...new Set(found.names.map((n) => n.split(" / ")[0]))].filter((n) => !named.some((v) => v.name === n)) : [];
  const variants = [...named, ...more.map((name) => ({ name, index: -1 }))];
  return {
    title: found.title.trim(),
    text: found.text.replace(/\s+/g, " ").trim().slice(0, 3000),
    images,
    variants: variants.length > 1 ? variants : [],
  };
}


/**
 * Best-effort read of a social post link (Instagram, TikTok, Pinterest…): its preview video or image
 * and caption. Many apps hide these from servers, so this often finds nothing; uploads always work.
 */
export async function readReferenceLink(raw: string): Promise<{ media: { mime: string; data: string }[]; text: string }> {
  const url = isSafePublicUrl(raw);
  if (!url) return { media: [], text: "" };
  try {
    const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html" }, redirect: "follow", signal: AbortSignal.timeout(8000) });
    if (!res.ok) return { media: [], text: "" };
    const html = (await res.text()).slice(0, 2_000_000);
    const text = [metaAll(html, "og:title")[0] ?? "", metaAll(html, "og:description")[0] ?? ""].join(" ").trim();
    const videos = [...metaAll(html, "og:video:secure_url"), ...metaAll(html, "og:video"), ...metaAll(html, "og:video:url")];
    const images = [...metaAll(html, "og:image"), ...metaAll(html, "twitter:image")];
    const media: { mime: string; data: string }[] = [];
    for (const candidate of [...videos.slice(0, 1), ...images.slice(0, 1)]) {
      const target = isSafePublicUrl(new URL(abs(candidate), url).toString());
      if (!target) continue;
      const r = await fetch(target, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(10000) }).catch(() => null);
      const type = r?.headers.get("content-type") ?? "";
      if (!r?.ok || !(type.startsWith("video/") || type.startsWith("image/"))) continue;
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > 18_000_000) continue;
      media.push({ mime: type.split(";")[0], data: buf.toString("base64") });
      if (type.startsWith("video/")) break; // a video says more than its cover image
    }
    return { media, text };
  } catch {
    return { media: [], text: "" };
  }
}
