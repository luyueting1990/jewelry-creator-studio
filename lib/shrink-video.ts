/** Uploads go through Vercel functions, which refuse request bodies over about 4.5 MB. */
export const MAX_UPLOAD_BYTES = 4_000_000;

/**
 * Shrinks a video in the browser so it can be uploaded: replays it into a 540-wide canvas and
 * re-records it at a low bitrate (the AI only needs to see the moves, not full quality).
 * Runs in real time, so a 20-second Reel takes about 20 seconds. Videos already small enough are returned as is.
 */
export async function shrinkVideo(file: File, onProgress?: (fraction: number) => void): Promise<File> {
  if (!file.type.startsWith("video/") || file.size <= MAX_UPLOAD_BYTES) return file;
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.src = url;
  video.muted = true;
  video.playsInline = true;
  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error("This video can't be opened here. Try an MP4."));
    });
    const seconds = Math.min(video.duration || 30, 30);
    const scale = Math.min(1, 540 / (video.videoWidth || 540));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(((video.videoWidth || 540) * scale) / 2) * 2;
    canvas.height = Math.round(((video.videoHeight || 960) * scale) / 2) * 2;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Couldn't shrink the video in this browser.");
    // Bitrate sized so the result stays well under the upload limit.
    const bits = Math.min(1_000_000, Math.floor((MAX_UPLOAD_BYTES * 8 * 0.5) / seconds)); // encoders overshoot, so aim at half the limit
    const type = ["video/mp4;codecs=avc1", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t));
    if (!type) throw new Error("Couldn't shrink the video in this browser.");
    const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: type, videoBitsPerSecond: bits });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const done = new Promise<void>((resolve) => (recorder.onstop = () => resolve()));
    let running = true;
    const draw = () => {
      if (!running) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      onProgress?.(Math.min(1, video.currentTime / seconds));
      if (video.currentTime >= seconds || video.ended) {
        running = false;
        video.pause();
        recorder.stop();
        return;
      }
      requestAnimationFrame(draw);
    };
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    recorder.start(1000);
    await video.play();
    requestAnimationFrame(draw);
    video.onended = () => {
      if (running) {
        running = false;
        recorder.stop();
      }
    };
    await done;
    const mime = type.split(";")[0];
    const out = new File(chunks, file.name.replace(/\.[^.]+$/, "") + (mime === "video/mp4" ? ".mp4" : ".webm"), { type: mime });
    if (out.size > MAX_UPLOAD_BYTES) throw new Error("The video is still too big after shrinking. Trim it to the part you need and try again.");
    return out;
  } finally {
    video.pause();
    URL.revokeObjectURL(url);
  }
}
