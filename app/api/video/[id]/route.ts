import { hasFalKey, videoStatus } from "@/lib/fal";

export const maxDuration = 30;

/** GET → { status: "processing" | "done" | "failed", url?, error? } */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (id.startsWith("demo-") || !hasFalKey()) return Response.json({ status: "done", url: null, demo: true });
  if (!/^[\w-]{8,80}$/.test(id)) return Response.json({ error: "Unknown video" }, { status: 400 });
  try {
    return Response.json(await videoStatus(id));
  } catch (err) {
    return Response.json({ status: "failed", error: err instanceof Error ? err.message : "Status check failed" });
  }
}
