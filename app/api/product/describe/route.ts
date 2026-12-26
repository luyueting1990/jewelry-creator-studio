import { checkLimit } from "@/lib/limits";
import { JewelryTypeSchema } from "@/lib/brief";
import { describePiece, hasGeminiKey } from "@/lib/gemini";
import { pieceReferences } from "@/lib/piece-photos";

export const maxDuration = 60;

/**
 * POST (form: photos, type, mismatched) → { description }: how the AI understands one piece from its photos
 * (its parts and how it is worn). Free (text model). The user confirms or fixes it before anything is made,
 * and the confirmed text is what every photo and video then follows.
 */
export async function POST(request: Request) {
  const limited = checkLimit(request, "brief");
  if (limited) return limited;
  const form = await request.formData();
  const type = JewelryTypeSchema.catch("earring").parse(String(form.get("type") ?? "earring"));
  const photos = form.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0).slice(0, 4);
  if (!photos.length) return Response.json({ error: "Add photos of the piece first." }, { status: 400 });
  if (!hasGeminiKey()) return Response.json({ description: `A ${type} (demo mode: connect the AI to read your photos).` });
  try {
    const kind = form.get("mismatched") === "1" ? "mismatched earring pair" : type;
    const description = await describePiece(kind, await pieceReferences(type, photos));
    if (!description) throw new Error("No description came back.");
    return Response.json({ description });
  } catch (err) {
    return Response.json({ error: `Couldn't read the photos: ${err instanceof Error ? err.message : "unknown error"}` }, { status: 502 });
  }
}
