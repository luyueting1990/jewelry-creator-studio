import { measureColors, type ColorVibe } from "./color-vibe";
import { openVideo, seek } from "./watch-reel";

const WIDE = 72;

/** The pixels of a picture or video frame, small. */
function pixels(source: CanvasImageSource, w: number, h: number): Uint8ClampedArray {
  const canvas = document.createElement("canvas");
  canvas.width = WIDE;
  canvas.height = Math.max(1, Math.round((WIDE * h) / Math.max(1, w)));
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
}

/** A stretch of a video. */
export type Stretch = { video: Blob | string; from: number; seconds: number };

/** Reads the color vibe of videos (or stretches of them) or photos in the browser: up to 12 moments, spread over all of them. */
export async function readColors(sources: (Blob | string | Stretch)[]): Promise<ColorVibe> {
  const frames: Uint8ClampedArray[] = [];
  const each = Math.max(2, Math.ceil(12 / sources.length));
  for (const one of sources) {
    const part = typeof one === "object" && "video" in one ? one : null;
    const source = part ? part.video : (one as Blob | string);
    if (typeof source !== "string" ? source.type.startsWith("image/") : source.startsWith("data:image/")) {
      const bitmap = await createImageBitmap(typeof source === "string" ? await fetch(source).then((r) => r.blob()) : source);
      frames.push(pixels(bitmap, bitmap.width, bitmap.height));
      bitmap.close();
      continue;
    }
    const { video, close } = await openVideo(source);
    try {
      const long = Math.min(video.duration || 0, 60);
      for (let i = 0; i < each; i++) {
        await seek(video, part ? Math.min(long, part.from + ((i + 0.5) / each) * part.seconds) : ((i + 0.5) / each) * long);
        frames.push(pixels(video, video.videoWidth, video.videoHeight));
      }
    } finally {
      close();
    }
  }
  return measureColors(frames);
}
