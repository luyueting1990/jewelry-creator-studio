import { GREY_H, GREY_W, measureReel, type ReelMeasure } from "./reel-motion";

/** What the browser saw: the measured cuts and camera, and one strip per shot (its first, middle and last moment). */
export type WatchedReel = { measure: ReelMeasure; strips: Blob[] };

const FPS = 20;
const MAX_SECONDS = 20;
const MAX_SHOTS = 14;
const PIC_W = 180;

export async function openVideo(source: Blob | string): Promise<{ video: HTMLVideoElement; close: () => void }> {
  const url = typeof source === "string" ? source : URL.createObjectURL(source);
  const video = document.createElement("video");
  video.crossOrigin = "anonymous";
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;
  await new Promise<void>((resolve, reject) => {
    video.onloadeddata = () => resolve();
    video.onerror = () => reject(new Error("This video can't be opened here."));
  });
  if (!Number.isFinite(video.duration)) {
    // Videos recorded in the browser have no length until their end has been visited once.
    await new Promise<void>((resolve) => {
      video.ondurationchange = () => Number.isFinite(video.duration) && resolve();
      video.currentTime = 1e7;
      setTimeout(resolve, 3000);
    });
  }
  return { video, close: () => typeof source !== "string" && URL.revokeObjectURL(url) };
}

export function seek(video: HTMLVideoElement, time: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const late = setTimeout(() => reject(new Error("The video stopped responding.")), 4000);
    video.onseeked = () => {
      clearTimeout(late);
      resolve();
    };
    video.currentTime = time;
  });
}

/** Steps through a video in the browser and measures it. Free, and a few seconds for a normal Reel. */
export async function measureVideo(source: Blob | string, onProgress?: (fraction: number) => void): Promise<ReelMeasure> {
  const { video, close } = await openVideo(source);
  try {
    const total = Math.max(1, Math.floor(Math.min(video.duration || 0, MAX_SECONDS) * FPS));
    const canvas = document.createElement("canvas");
    canvas.width = GREY_W;
    canvas.height = GREY_H;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.imageSmoothingQuality = "high";
    const frames: Uint8Array[] = [];
    for (let i = 0; i < total; i++) {
      await seek(video, (i + 0.5) / FPS);
      ctx.drawImage(video, 0, 0, GREY_W, GREY_H);
      const { data } = ctx.getImageData(0, 0, GREY_W, GREY_H);
      const grey = new Uint8Array(GREY_W * GREY_H);
      for (let p = 0; p < grey.length; p++) grey[p] = (data[p * 4] * 77 + data[p * 4 + 1] * 150 + data[p * 4 + 2] * 29) >> 8;
      frames.push(grey);
      if (i % 10 === 0) onProgress?.(i / total);
    }
    return measureReel(frames, FPS);
  } finally {
    close();
  }
}

/** Measures the uploaded Reel and takes a small strip of pictures from each shot, so the AI sees exactly what every cut changes. */
export async function watchReel(file: Blob, onProgress?: (fraction: number) => void): Promise<WatchedReel> {
  const measure = await measureVideo(file, (p) => onProgress?.(p * 0.9));
  const { video, close } = await openVideo(file);
  try {
    const h = Math.round((PIC_W * (video.videoHeight || 16)) / (video.videoWidth || 9));
    const starts = [0, ...measure.cuts.map((c) => c.time)].slice(0, MAX_SHOTS);
    const strips: Blob[] = [];
    for (const [i, start] of starts.entries()) {
      const end = measure.cuts[i]?.time ?? measure.seconds;
      const canvas = document.createElement("canvas");
      canvas.width = PIC_W * 3;
      canvas.height = h;
      const ctx = canvas.getContext("2d")!;
      const edge = Math.min(0.06, (end - start) / 4);
      for (const [k, time] of [start + edge, (start + end) / 2, end - edge].entries()) {
        await seek(video, Math.max(0, time));
        ctx.drawImage(video, k * PIC_W, 0, PIC_W, h);
      }
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.62));
      if (blob) strips.push(blob);
    }
    onProgress?.(1);
    return { measure, strips };
  } finally {
    close();
  }
}

/** One moment of a video as a small grey picture (to compare positions) and as a JPEG (to show the AI). */
export async function grabMoment(source: Blob, time: number, width = 720): Promise<{ grey: Uint8Array; jpeg: string }> {
  const { video, close } = await openVideo(source);
  try {
    await seek(video, Math.max(0, Math.min(time, (video.duration || time) - 0.02)));
    const small = document.createElement("canvas");
    small.width = GREY_W;
    small.height = GREY_H;
    const s = small.getContext("2d", { willReadFrequently: true })!;
    s.imageSmoothingQuality = "high";
    s.drawImage(video, 0, 0, GREY_W, GREY_H);
    const { data } = s.getImageData(0, 0, GREY_W, GREY_H);
    const grey = new Uint8Array(GREY_W * GREY_H);
    for (let p = 0; p < grey.length; p++) grey[p] = (data[p * 4] * 77 + data[p * 4 + 1] * 150 + data[p * 4 + 2] * 29) >> 8;
    const big = document.createElement("canvas");
    big.width = width;
    big.height = Math.round((width * (video.videoHeight || 16)) / (video.videoWidth || 9));
    big.getContext("2d")!.drawImage(video, 0, 0, big.width, big.height);
    return { grey, jpeg: big.toDataURL("image/jpeg", 0.85) };
  } finally {
    close();
  }
}
