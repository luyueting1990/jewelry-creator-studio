"use client";

import { CAMERA_FPS, cameraFrame, nearFrom, poseAt, type CameraMove, type Near } from "./camera-move";
import { encodeFrames } from "./export-video";

/** What the camera needs besides the picture: a mark of what is near, and where the jewelry is. */
export type CameraView = { front?: string; at?: { x: number; y: number } };

async function pixels(src: string): Promise<ImageData> {
  const img = new Image();
  img.src = src;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

/**
 * Films a finished picture by moving only the camera, in the browser and for free.
 */
export async function cameraClip(image: string, view: CameraView, opts: { move: CameraMove; seconds: number; seed: number; size?: [number, number]; onProgress?: (p: number) => void }): Promise<Blob> {
  const src = await pixels(image);
  let near: Near | null = null;
  if (view.front) {
    const m = await pixels(view.front).catch(() => null);
    if (m) near = nearFrom(Uint8Array.from({ length: m.width * m.height }, (_, i) => m.data[i * 4]), m.width, m.height);
  }
  const [W, H] = opts.size ?? [1080, 1920];
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const { kind, speed } = opts.move, count = Math.ceil((opts.seconds + 0.1) * CAMERA_FPS);
  const frame = ctx.createImageData(W, H);
  return encodeFrames(
    count,
    CAMERA_FPS,
    async (k) => {
      cameraFrame(src.data, src.width, src.height, poseAt(kind, k / CAMERA_FPS, opts.seconds, opts.seed, speed), view.at ?? { x: 0.5, y: 0.5 }, near, W, H, frame.data);
      ctx.putImageData(frame, 0, 0);
      const blob = await new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("Couldn't draw the video"))), "image/jpeg", 0.95));
      return new Uint8Array(await blob.arrayBuffer());
    },
    opts.onProgress,
  );
}
