"use client";

import type { FFmpeg } from "@ffmpeg/ffmpeg";
import { joinFilter } from "./join-shots";
import type { MovePoint } from "./reel-motion";

/**
 * Final export runs in the browser with ffmpeg.wasm: no file-size limits on the server and no cost.
 * Output: MP4 (H.264 + AAC), 30 fps, the video's own length, vertical 9:16 at 2K or 4K, music trimmed and faded out.
 */

export type Resolution = "2k" | "4k";
const SIZE: Record<Resolution, string> = { "2k": "1440:2560", "4k": "2160:3840" };
const CORE = "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm";

let loading: Promise<FFmpeg> | null = null;

async function ffmpeg(): Promise<FFmpeg> {
  loading ??= (async () => {
    const [{ FFmpeg }, { toBlobURL }] = await Promise.all([
      // Served from public/ffmpeg (see scripts/copy-ffmpeg.mjs); not bundled.
      import(/* turbopackIgnore: true */ /* webpackIgnore: true */ "/ffmpeg/index.js" as string) as Promise<typeof import("@ffmpeg/ffmpeg")>,
      import("@ffmpeg/util"),
    ]);
    const ff = new FFmpeg();
    await ff.load({
      coreURL: await toBlobURL(`${CORE}/ffmpeg-core.js`, "text/javascript"),
      wasmURL: await toBlobURL(`${CORE}/ffmpeg-core.wasm`, "application/wasm"),
    });
    return ff;
  })();
  loading.catch(() => {
    loading = null; // let the next export try loading again
  });
  return loading;
}

export async function exportVideo(
  videoUrl: string,
  opts: { resolution: Resolution; seconds?: number; music?: File | null; musicStart?: number; onProgress?: (p: number) => void },
): Promise<Blob> {
  const ff = await ffmpeg();
  const { fetchFile } = await import("@ffmpeg/util");
  const onProgress = ({ progress }: { progress: number }) => opts.onProgress?.(Math.min(1, Math.max(0, progress)));
  ff.on("progress", onProgress);
  const secs = Math.round((opts.seconds ?? 5) * 100) / 100;
  try {
    await ff.writeFile("in.mp4", await fetchFile(videoUrl));
    const scale = `scale=${SIZE[opts.resolution]}:force_original_aspect_ratio=increase:flags=lanczos,crop=${SIZE[opts.resolution]},fps=30`;
    const args = ["-i", "in.mp4"];
    if (opts.music) {
      await ff.writeFile("music", await fetchFile(opts.music));
      args.push("-ss", String(opts.musicStart ?? 0), "-i", "music");
      args.push("-map", "0:v:0", "-map", "1:a:0", "-af", `afade=t=out:st=${Math.max(0, secs - 0.8)}:d=0.8`, "-c:a", "aac", "-b:a", "192k");
    } else {
      args.push("-an");
    }
    args.push("-vf", scale, "-t", String(secs), "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "out.mp4");
    const code = await ff.exec(args);
    if (code !== 0) throw new Error("Export failed");
    const data = await ff.readFile("out.mp4");
    return new Blob([new Uint8Array(data as Uint8Array)], { type: "video/mp4" });
  } finally {
    ff.off("progress", onProgress);
  }
}

/** Turns pictures (JPEG, one a frame) into a clip that is cut like any filmed one. */
export async function encodeFrames(count: number, fps: number, frame: (k: number) => Promise<Uint8Array>, onProgress?: (p: number) => void): Promise<Blob> {
  const ff = await ffmpeg();
  const name = (k: number) => `cam${String(k).padStart(4, "0")}.jpg`;
  const progress = ({ progress: p }: { progress: number }) => onProgress?.(0.7 + 0.3 * Math.min(1, Math.max(0, p)));
  let made = 0;
  try {
    for (; made < count; made++) {
      await ff.writeFile(name(made), await frame(made));
      onProgress?.((0.7 * (made + 1)) / count);
      await new Promise((r) => setTimeout(r)); // lets the page show the progress
    }
    ff.on("progress", progress);
    const code = await ff.exec(["-framerate", String(fps), "-i", "cam%04d.jpg", "-vf", "scale=out_color_matrix=bt709:out_range=tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "14", "-pix_fmt", "yuv420p", "camera.mp4"]);
    if (code !== 0) throw new Error("The camera move couldn't be made into a video");
    return new Blob([new Uint8Array((await ff.readFile("camera.mp4")) as Uint8Array)], { type: "video/mp4" });
  } finally {
    ff.off("progress", progress);
    for (let k = 0; k < made; k++) await ff.deleteFile(name(k)).catch(() => {});
    await ff.deleteFile("camera.mp4").catch(() => {});
  }
}

/** One shot of the finished video: `seconds` of the clip at `url`, starting at `from` (0 when left out). */
export type FilmPiece = { url: string; seconds: number; from?: number; /** Color table (.cube text) for this piece only. */ cube?: string; nudge?: { x: number; y: number } };

/**
 * Cuts the film: every shot trimmed to its exact length (to the frame) and joined with hard cuts, no audio.
 * `moves` replays the camera movement measured around the Reel's own cuts. `size` is the finished width and height.
 * `cube` is a color table (.cube text) for the user's color vibe.
 */
export async function joinShots(pieces: FilmPiece[], opts: { moves?: MovePoint[][]; size?: [number, number]; cube?: string; onProgress?: (p: number) => void } = {}): Promise<Blob> {
  const ff = await ffmpeg();
  const { fetchFile } = await import("@ffmpeg/util");
  const logs: string[] = [];
  const log = ({ message }: { message: string }) => {
    logs.push(message);
    if (logs.length > 8) logs.shift();
  };
  const progress = ({ progress: p }: { progress: number }) => opts.onProgress?.(Math.min(1, Math.max(0, p)));
  ff.on("log", log);
  ff.on("progress", progress);
  const [w, h] = opts.size ?? [720, 1280];
  const extra: string[] = [];
  const files = new Map<string, string>(); // each clip is loaded once, even when several shots come from it
  try {
    for (const { url } of pieces) {
      if (files.has(url)) continue;
      const name = `in${files.size}.mp4`;
      files.set(url, name);
      await ff.writeFile(name, await fetchFile(url));
    }
    if (opts.cube) await ff.writeFile("vibe.cube", new TextEncoder().encode(opts.cube));
    const looks = pieces.map((p, i) => (p.cube ? `piece${i}.cube` : undefined));
    for (const [i, p] of pieces.entries()) if (p.cube) await ff.writeFile(looks[i]!, new TextEncoder().encode(p.cube));
    extra.push(...looks.filter((x): x is string => Boolean(x)));
    const parts = pieces.map((p, i) => ({ file: files.get(p.url)!, from: p.from ?? 0, seconds: p.seconds, look: looks[i], nudge: p.nudge }));
    const code = await ff.exec([
      ...parts.flatMap((p) => ["-i", p.file]),
      "-filter_complex",
      joinFilter(parts, opts.moves ?? [], w, h, opts.cube ? "vibe.cube" : undefined),
      "-map", "[out]", "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "17", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "movie.mp4",
    ]);
    if (code !== 0) throw new Error(`joining: ${logs.slice(-2).join(" ")}`);
    const data = await ff.readFile("movie.mp4");
    opts.onProgress?.(1);
    return new Blob([new Uint8Array(data as Uint8Array)], { type: "video/mp4" });
  } catch (e) {
    throw e instanceof Error ? e : new Error(String((e as { message?: string })?.message ?? e));
  } finally {
    for (const f of [...files.values(), "movie.mp4", ...(opts.cube ? ["vibe.cube"] : []), ...extra]) await ff.deleteFile(f).catch(() => {});
    ff.off("log", log);
    ff.off("progress", progress);
  }
}
