"use client";

import type { FFmpeg } from "@ffmpeg/ffmpeg";

/**
 * Final export runs in the browser with ffmpeg.wasm: no file-size limits on the server and no cost.
 * Output: MP4 (H.264 + AAC), 30 fps, exactly 5 or 8 seconds, vertical 9:16 at 2K or 4K, music trimmed and faded out.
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
  const secs = opts.seconds === 8 ? 8 : 5;
  try {
    await ff.writeFile("in.mp4", await fetchFile(videoUrl));
    const scale = `scale=${SIZE[opts.resolution]}:force_original_aspect_ratio=increase:flags=lanczos,crop=${SIZE[opts.resolution]},fps=30`;
    const args = ["-i", "in.mp4"];
    if (opts.music) {
      await ff.writeFile("music", await fetchFile(opts.music));
      args.push("-ss", String(opts.musicStart ?? 0), "-i", "music");
      args.push("-map", "0:v:0", "-map", "1:a:0", "-af", `afade=t=out:st=${secs - 0.8}:d=0.8`, "-c:a", "aac", "-b:a", "192k");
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

/** Cuts the mini movie: the first `seconds[i]` of each clip, joined with hard cuts, no audio.
 *  Stream copy (no re-encoding): all clips come from the same model at the same size, so this takes seconds, even on phones. */
export async function cutClips(urls: string[], seconds: number[], onProgress?: (p: number) => void): Promise<Blob> {
  const ff = await ffmpeg();
  const { fetchFile } = await import("@ffmpeg/util");
  const logs: string[] = [];
  const log = ({ message }: { message: string }) => {
    logs.push(message);
    if (logs.length > 8) logs.shift();
  };
  ff.on("log", log);
  const files: string[] = [];
  try {
    const parts: string[] = [];
    for (const [i, url] of urls.entries()) {
      onProgress?.(i / (urls.length + 1));
      const src = `in${i}.mp4`;
      const out = `p${i}.mp4`;
      files.push(src, out);
      await ff.writeFile(src, await fetchFile(url));
      const code = await ff.exec(["-i", src, "-t", String(Math.max(1, seconds[i] ?? 2)), "-an", "-c", "copy", out]);
      if (code !== 0) throw new Error(`shot ${i + 1}: ${logs.slice(-2).join(" ")}`);
      parts.push(out);
    }
    files.push("list.txt", "movie.mp4");
    await ff.writeFile("list.txt", parts.map((p) => `file '${p}'`).join("\n"));
    const code = await ff.exec(["-f", "concat", "-safe", "0", "-i", "list.txt", "-c", "copy", "-movflags", "+faststart", "movie.mp4"]);
    if (code !== 0) throw new Error(`joining: ${logs.slice(-2).join(" ")}`);
    const data = await ff.readFile("movie.mp4");
    onProgress?.(1);
    return new Blob([new Uint8Array(data as Uint8Array)], { type: "video/mp4" });
  } catch (e) {
    throw e instanceof Error ? e : new Error(String((e as { message?: string })?.message ?? e));
  } finally {
    for (const f of files) await ff.deleteFile(f).catch(() => {});
    ff.off("log", log);
  }
}
