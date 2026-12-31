import { afterEach, describe, expect, it, vi } from "vitest";
import { falImage } from "@/lib/fal";

describe("pictures made on fal", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
  const ask = async (photos: string[]) => {
    const seen: { url: string; body: Record<string, unknown> }[] = [];
    vi.stubEnv("FAL_KEY", "test");
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      seen.push({ url, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify({ images: [{ url: "data:image/png;base64,AAAA" }] }));
    });
    await falImage("a rose", photos, "9:16");
    return seen[0];
  };
  it("edits photos when there are some", async () => {
    const { url, body } = await ask(["data:image/jpeg;base64,AA"]);
    expect(url).toMatch(/\/edit$/);
    expect(body.image_urls).toHaveLength(1);
  });
  it("draws from words alone when there are none", async () => {
    const { url, body } = await ask([]);
    expect(url).not.toMatch(/\/edit$/);
    expect(body).not.toHaveProperty("image_urls");
  });
});
