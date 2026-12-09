import { hasFalKey, videoStatus } from "@/lib/fal";
import { geminiFileState } from "@/lib/gemini-video";

export const maxDuration = 30;

/** GET → { status: "processing" | "done" | "failed", url?, error? } */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (id.startsWith("g-")) {
    const fileId = id.slice(2);
    if (!/^[\w-]{4,80}$/.test(fileId)) return Response.json({ error: "Unknown video" }, { status: 400 });
    try {
      const state = await geminiFileState(fileId);
      if (state === "ACTIVE") return Response.json({ status: "done", url: `/api/video/file/${fileId}` });
      return Response.json(state === "FAILED" ? { status: "failed", error: "Video failed" } : { status: "processing" });
    } catch (err) {
      return Response.json({ status: "failed", error: err instanceof Error ? err.message : "Status check failed" });
    }
  }
  if (id.startsWith("demo-") || !hasFalKey()) return Response.json({ status: "done", url: null, demo: true });
  if (!/^[\w-]{8,80}$/.test(id)) return Response.json({ error: "Unknown video" }, { status: 400 });
  try {
    return Response.json(await videoStatus(id));
  } catch (err) {
    return Response.json({ status: "failed", error: err instanceof Error ? err.message : "Status check failed" });
  }
}
