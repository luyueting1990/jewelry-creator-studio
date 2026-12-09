import { checkLimit } from "@/lib/limits";
import { currentUserId } from "@/lib/credits";
import { JewelryTypeSchema } from "@/lib/brief";

export const maxDuration = 60;

/**
 * POST multipart { photo, type } → { image: data URI PNG } with only the jewelry kept (transparent background).
 * Background removal keeps the real pixels of the piece; it doesn't redraw it. Costs about $0.03 on fal.ai.
 */
export async function POST(request: Request) {
  const limited = checkLimit(request, "light");
  if (limited) return limited;
  if (!process.env.FAL_KEY) return Response.json({ error: "Background cleanup isn't set up yet." }, { status: 503 });
  if (!(await currentUserId())) return Response.json({ error: "Sign in to clean photos." }, { status: 401 });
  const form = await request.formData();
  const photo = form.get("photo");
  const type = JewelryTypeSchema.catch("earring").parse(form.get("type"));
  if (!(photo instanceof File) || !photo.type.startsWith("image/") || photo.size > 4_000_000) {
    return Response.json({ error: "Send one photo under 4 MB." }, { status: 400 });
  }
  const dataUri = `data:${photo.type};base64,${Buffer.from(await photo.arrayBuffer()).toString("base64")}`;
  const res = await fetch("https://fal.run/fal-ai/bria/background/remove", {
    method: "POST",
    headers: { Authorization: `Key ${process.env.FAL_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      image_url: dataUri,
      prompt: `only the ${type} jewelry; remove any person, ear, hand, neck, skin, hair, clothing and background`,
      sync_mode: true,
    }),
  });
  const json = (await res.json().catch(() => ({}))) as { image?: { url?: string }; detail?: unknown };
  if (!res.ok || !json.image?.url) {
    const detail = typeof json.detail === "string" ? json.detail : JSON.stringify(json.detail ?? "");
    return Response.json({ error: `Cleanup failed: ${detail || res.status}` }, { status: 502 });
  }
  let image = json.image.url;
  if (!image.startsWith("data:")) {
    const r = await fetch(image);
    image = `data:${r.headers.get("content-type") ?? "image/png"};base64,${Buffer.from(await r.arrayBuffer()).toString("base64")}`;
  }
  return Response.json({ image });
}
