import { checkLimit } from "@/lib/limits";
import { JewelryTypeSchema } from "@/lib/brief";
import { currentUserId } from "@/lib/credits";
import { hasFalKey, videoStatus } from "@/lib/fal";
import { VIDEO_MODEL, dataUrlToPart, generateJson, hasGeminiKey, videoFps, type Part } from "@/lib/gemini";
import { FilmShot, Problems, filmCheckQuestion, filmTimes } from "@/lib/one-run";
import { checkFilmTicket, retryPass } from "@/lib/pass";
import { WORN } from "@/lib/worn";
import { z } from "zod";

export const maxDuration = 120;

const MAX_BYTES = 19_000_000; // Gemini's limit for a video sent inside the request

const Body = z.object({
  id: z.string().regex(/^film-[\w-]{8,80}$/),
  products: z.array(z.string().startsWith("data:image/").max(900_000)).max(4),
  shots: z.array(FilmShot).min(1).max(6),
  types: z.array(JewelryTypeSchema).min(1).max(10),
  noModel: z.boolean().optional(),
  ticket: z.string().max(200).optional(),
});

/** POST → { problems, retry? }: a second AI watches the finished film against the plan and the product photos, before the user does. */
export async function POST(request: Request) {
  const limited = checkLimit(request, "light");
  if (limited) return limited;
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Film it first." }, { status: 400 });
  if (!hasGeminiKey() || !hasFalKey()) return Response.json({ problems: [] });
  const uid = await currentUserId();
  if (!uid) return Response.json({ error: "Sign in first." }, { status: 401 });
  const { id, products, shots, types, noModel = false, ticket } = body.data;
  try {
    const film = await videoStatus(id); // the film's address comes from fal, never from the request
    if (film.status !== "done") return Response.json({ error: "The film isn't ready yet." }, { status: 409 });
    const res = await fetch(film.url);
    const data = Buffer.from(await res.arrayBuffer());
    if (!res.ok || data.length > MAX_BYTES) throw new Error("the film couldn't be opened");
    const parts: Part[] = [
      { inline_data: { mime_type: "video/mp4", data: data.toString("base64") }, video_metadata: { fps: videoFps(filmTimes(shots).total) } },
      ...(products.length ? [{ text: "PRODUCT photos:" }, ...products.map(dataUrlToPart)] : []),
      { text: filmCheckQuestion(shots, types.map((t) => (noModel ? `the ${t}` : WORN[t] ?? `the ${t}`)).join("; "), noModel) },
    ];
    const { problems } = Problems.parse(await generateJson(parts, { model: VIDEO_MODEL, temperature: 0 }));
    // A serious problem is the app's fault, so one more film is on the app (never a second one).
    const free = problems.some((p) => p.serious) && checkFilmTicket(uid, id, ticket)?.kind === "first";
    return Response.json({ problems, retry: free ? retryPass(uid, id) : undefined });
  } catch (err) {
    // The check is extra care: when it can't run, the user simply sees the film.
    console.warn("film check skipped:", err instanceof Error ? err.message : err);
    return Response.json({ problems: [], skipped: true });
  }
}
