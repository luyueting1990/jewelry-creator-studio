import { geminiFileDownload } from "@/lib/gemini-video";

export const maxDuration = 60;

/**
 * Serves a finished Gemini video so the browser can play and export it (the key stays here).
 * iPhone Safari only plays video from servers that answer byte-range requests, so we do.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[\w-]{4,80}$/.test(id)) return new Response("Unknown video", { status: 400 });
  const res = await geminiFileDownload(id);
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    console.error("video download failed", res.status, detail.slice(0, 300));
    return new Response("Video not found", { status: 404 });
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  const type = res.headers.get("content-type")?.startsWith("video/") ? res.headers.get("content-type")! : "video/mp4";
  const base = { "Content-Type": type, "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=86400" };

  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") ?? "");
  if (range) {
    const size = bytes.length;
    let start = range[1] ? Number(range[1]) : size - Number(range[2]);
    let end = range[1] && range[2] ? Number(range[2]) : size - 1;
    start = Math.max(0, start);
    end = Math.min(size - 1, end);
    if (start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    return new Response(bytes.slice(start, end + 1), {
      status: 206,
      headers: { ...base, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) },
    });
  }
  return new Response(bytes, { headers: { ...base, "Content-Length": String(bytes.length) } });
}
