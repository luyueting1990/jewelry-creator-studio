"use client";

import type { FFmpeg } from "@ffmpeg/ffmpeg";

/**
 * Final export runs in the browser with ffmpeg.wasm: no file-size limits on the server and no cost.
 * Output: MP4 (H.264 + AAC), 30 fps, exactly 5 or 8 seconds, vertical 9:16 at 2K or 4K, music trimmed and faded out.
 */

export type Resolution = "2k" | "4k";
const SIZE: Record<Resolution, string> = { "2k": "1440:2560", "4k": "2160:3840" };
const CORE = "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/umd";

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

/** Cuts the mini movie: the first `seconds[i]` of each clip, 1080×1920 at 30 fps, hard cuts, no audio. */
export async function cutClips(urls: string[], seconds: number[], onProgress?: (p: number) => void): Promise<Blob> {
  const ff = await ffmpeg();
  const { fetchFile } = await import("@ffmpeg/util");
  const handler = ({ progress }: { progress: number }) => onProgress?.(Math.min(1, Math.max(0, progress)));
  ff.on("progress", handler);
  try {
    const args: string[] = [];
    for (const [i, url] of urls.entries()) {
      await ff.writeFile(`c${i}.mp4`, await fetchFile(url));
      args.push("-i", `c${i}.mp4`);
    }
    const chains = urls.map(
      (_, i) =>
        `[${i}:v]trim=0:${Math.max(1, seconds[i] ?? 2)},setpts=PTS-STARTPTS,scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,setsar=1[v${i}]`,
    );
    const filter = `${chains.join(";")};${urls.map((_, i) => `[v${i}]`).join("")}concat=n=${urls.length}:v=1:a=0[out]`;
    args.push("-filter_complex", filter, "-map", "[out]", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "movie.mp4");
    if ((await ff.exec(args)) !== 0) throw new Error("Couldn't cut the clips together");
    const data = await ff.readFile("movie.mp4");
    return new Blob([new Uint8Array(data as Uint8Array)], { type: "video/mp4" });
  } finally {
    ff.off("progress", handler);
  }
}
