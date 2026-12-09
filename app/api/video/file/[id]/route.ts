import { geminiFileDownload } from "@/lib/gemini-video";

export const maxDuration = 60;

/** Streams a finished Gemini video so the browser can play and export it (the key stays here). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[\w-]{4,80}$/.test(id)) return new Response("Unknown video", { status: 400 });
  const res = await geminiFileDownload(id);
  if (!res.ok || !res.body) return new Response("Video not found", { status: 404 });
  return new Response(res.body, {
    headers: { "Content-Type": "video/mp4", "Cache-Control": "private, max-age=86400" },
  });
}
