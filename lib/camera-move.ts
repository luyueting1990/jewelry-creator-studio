/**
 * Films a finished picture by moving only the camera: nothing in it is drawn again, so the jewelry in the video is the
 * jewelry in the picture, in every frame. The person is nearer than what is behind her, so the two move a little
 * differently, the way they do for a real hand-held phone. Pure math on raw pixels: it runs in the browser and in tests.
 */

export const CAMERA_FPS = 30;

export type CameraKind = "in" | "out" | "left" | "right" | "still";

/** What the words ask the camera to do; null when they say nothing about it. */
export function cameraWish(text: string): CameraKind | null {
  const t = text.toLowerCase();
  const cam = /\b(camera|shot|frame|lens|view)\b/.test(t) ? t : "";
  if (/\b(pull(s|ing)? (back|out|away)|zoom(s|ing)? out|mov(es|ing) (back|away)|push(es|ing)? out|back(s|ing)? away)\b/.test(t)) return "out";
  if (/\b(push(es|ing)?[- ]in|zoom(s|ing)? in|mov(es|ing) (in|closer)|comes? closer|dolly in)\b/.test(t)) return "in";
  if (/\b(pans?|slides?|drifts?|moves?|tracks?|glides?)\b[^.]{0,20}\bleft\b/.test(cam)) return "left";
  if (/\b(pans?|slides?|drifts?|moves?|tracks?|glides?)\b[^.]{0,20}\bright\b/.test(cam)) return "right";
  if (/\b(camera (stays|is|holds)( completely| perfectly)? (still|steady|fixed|locked)|static (camera|shot)|locked[- ]off|tripod)\b/.test(t)) return "still";
  return null;
}

/** How the camera moves in a scene. Without a wish it comes slowly closer, as most jewelry close-ups do. */
export type CameraMove = { kind: CameraKind; speed: number };
export const cameraMove = (text: string): CameraMove => ({ kind: cameraWish(text) ?? "in", speed: cameraWish(text) ? cameraSpeed(text) : 1 });

/** The move after a remark like "slower" or "zoom out instead": only what it names changes. */
export const changeMove = (now: CameraMove, note: string): CameraMove => ({ kind: cameraWish(note) ?? now.kind, speed: Math.max(0.4, Math.min(2, now.speed * cameraSpeed(note))) });

export const CAMERA_MOVES: { kind: CameraKind; label: string }[] = [
  { kind: "in", label: "Comes closer" },
  { kind: "out", label: "Pulls back" },
  { kind: "left", label: "Slides left" },
  { kind: "right", label: "Slides right" },
  { kind: "still", label: "Almost still" },
];

/** How fast: "slower" and "faster" in the user's words, 1 without them. */
export const cameraSpeed = (text: string): number => (/\b(slow(er|ly)?|gentl[ey]|calm(er)?|subtle)\b/i.test(text) ? 0.65 : /\b(fast(er)?|quick(er|ly)?|stronger)\b/i.test(text) ? 1.6 : 1);

/** True when a change asked for is about the camera alone, so nothing has to be filmed for it. */
export const aboutCamera = (text: string): boolean => /\b(camera|zoom\w*|push(es|ing)?[- ]?(in|out)|pull(s|ing)?[- ]?(back|out)|pans?|panning|dolly)\b/i.test(text) && !/\b(she|her|he|his|hair|hands?|heads?|smil\w+|turns?|walks?|looks?)\b/i.test(text);

/** Where the camera is at one moment: how much closer, how far to the side (parts of the width) and how far it is tilted (radians). */
export type Pose = { zoom: number; x: number; y: number; tilt: number };

const ROOM = 1.045; // a little closer than the picture from the start, so the hand's sway never shows an edge

const side = (kind: CameraKind) => (kind === "left" ? -1 : kind === "right" ? 1 : 0);

/** A hand that holds a phone: a few slow waves on top of the movement, never the same twice (`seed`). */
export function poseAt(kind: CameraKind, t: number, seconds: number, seed = 1, speed = 1): Pose {
  const p = Math.max(0, Math.min(1, t / Math.max(0.1, seconds)));
  // It is already moving when the scene starts and still moving when it ends: that is how a cut out of a longer take looks.
  const go = p + Math.sin(2 * Math.PI * p) * -0.03;
  const wave = (k: number, hz: number) => Math.sin(2 * Math.PI * hz * t + seed * 12.9898 * k + k);
  const hand = kind === "still" ? 0.25 : 1;
  const sway = { x: (wave(1, 0.23) * 0.6 + wave(2, 0.61) * 0.28 + wave(3, 1.37) * 0.09) * 0.0062 * hand, y: (wave(4, 0.19) * 0.6 + wave(5, 0.53) * 0.3 + wave(6, 1.61) * 0.09) * 0.0066 * hand, tilt: (wave(7, 0.17) * 0.7 + wave(8, 0.47) * 0.3) * 0.0042 * hand };
  const far = Math.min(1, 0.45 + seconds * 0.14) * speed; // a short scene moves less far, not faster
  const zoom = kind === "in" ? ROOM + 0.085 * far * go : kind === "out" ? ROOM + 0.085 * far * (1 - go) : side(kind) ? ROOM + 0.045 : ROOM + 0.015;
  return { zoom, x: sway.x + side(kind) * (go - 0.5) * 0.03 * Math.min(1, far), y: sway.y, tilt: sway.tilt };
}

/** How near each pixel is, 0 (behind) to 1 (the person and the jewelry), a quarter of the picture's size. */
export type Near = { data: Float32Array; w: number; h: number };

/**
 * Makes the near map from a mark of the person: everything in and right around the mark moves as one, so neither the
 * jewelry nor her outline is ever bent; the change happens in the soft background beside her.
 */
export function nearFrom(mask: Uint8Array, w: number, h: number): Near {
  const d = new Float32Array(w * h), far = Math.max(4, Math.round(w * 0.16)), keep = Math.max(1, Math.round(w * 0.018));
  for (let i = 0; i < d.length; i++) d[i] = mask[i] > 127 ? 0 : 1e6;
  // Distance to the person (two sweeps).
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (x) d[i] = Math.min(d[i], d[i - 1] + 1); if (y) { d[i] = Math.min(d[i], d[i - w] + 1); if (x) d[i] = Math.min(d[i], d[i - w - 1] + 1.414); if (x < w - 1) d[i] = Math.min(d[i], d[i - w + 1] + 1.414); } }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (x < w - 1) d[i] = Math.min(d[i], d[i + 1] + 1); if (y < h - 1) { d[i] = Math.min(d[i], d[i + w] + 1); if (x < w - 1) d[i] = Math.min(d[i], d[i + w + 1] + 1.414); if (x) d[i] = Math.min(d[i], d[i + w - 1] + 1.414); } }
  const data = d.map((v) => { const p = Math.max(0, Math.min(1, (v - keep) / far)); return 1 - p * p * (3 - 2 * p); });
  return { data, w, h };
}

/** One frame: `src` (RGBA, w × h) seen from `pose`, looking at `at` (parts of the picture), as W × H RGBA. */
export function cameraFrame(src: Uint8ClampedArray | Uint8Array, w: number, h: number, pose: Pose, at: { x: number; y: number }, near: Near | null, W: number, H: number, out = new Uint8ClampedArray(W * H * 4)): Uint8ClampedArray {
  const fit = Math.min(w / W, h / H), cos = Math.cos(pose.tilt), sin = Math.sin(pose.tilt);
  // What is behind her gets closer more slowly and sways less.
  const back = { zoom: 1 + (pose.zoom - 1) * 0.55, x: pose.x * 0.45, y: pose.y * 0.45 };
  const cx = w / 2, cy = h / 2;
  // The camera moves toward the jewelry, as far as the picture's edges allow with a hand's sway to spare. Whatever the sway
  // does on top, the window stays inside the picture.
  const aim = (p: { zoom: number; x: number; y: number }, sway: number) => {
    const halfW = ((W / 2) * cos + (H / 2) * Math.abs(sin)) * (fit / p.zoom), halfH = ((H / 2) * cos + (W / 2) * Math.abs(sin)) * (fit / p.zoom);
    const roomX = Math.max(0, cx - (W / 2) * (fit / p.zoom) - sway * w), roomY = Math.max(0, cy - (H / 2) * (fit / p.zoom) - sway * w);
    const keep = (v: number, half: number, size: number) => Math.max(half + 1, Math.min(size - half - 1, v));
    return {
      x: keep(cx + Math.max(-roomX, Math.min(roomX, (at.x - 0.5) * 2 * roomX)) + p.x * w, halfW, w),
      y: keep(cy + Math.max(-roomY, Math.min(roomY, (at.y - 0.5) * 2 * roomY)) + p.y * w, halfH, h),
    };
  };
  const A = aim(pose, 0.0125), B = aim(back, 0.008);
  const nearAt = (x: number, y: number) => {
    if (!near) return 1;
    const u = Math.max(0, Math.min(near.w - 1.001, (x / w) * near.w - 0.5)), v = Math.max(0, Math.min(near.h - 1.001, (y / h) * near.h - 0.5));
    const X = u | 0, Y = v | 0, a = u - X, b = v - Y, i = Y * near.w + X, d = near.data;
    return (d[i] * (1 - a) + d[i + 1] * a) * (1 - b) + (d[i + near.w] * (1 - a) + d[i + near.w + 1] * a) * b;
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = (x + 0.5 - W / 2) * fit, dy = (y + 0.5 - H / 2) * fit, rx = dx * cos + dy * sin, ry = -dx * sin + dy * cos;
    const fx = A.x + rx / pose.zoom, fy = A.y + ry / pose.zoom;
    let sx = fx, sy = fy;
    if (near) {
      const gx = B.x + rx / back.zoom, gy = B.y + ry / back.zoom;
      // Which layer is seen here: look where the nearer one would be, then correct once.
      let n = nearAt(fx, fy);
      n = Math.max(n, nearAt(gx + (fx - gx) * n, gy + (fy - gy) * n));
      sx = gx + (fx - gx) * n;
      sy = gy + (fy - gy) * n;
    }
    sx = Math.max(0, Math.min(w - 1.001, sx - 0.5));
    sy = Math.max(0, Math.min(h - 1.001, sy - 0.5));
    const X = sx | 0, Y = sy | 0, a = sx - X, b = sy - Y, i = (Y * w + X) * 4, o = (y * W + x) * 4, r = w * 4;
    const p = (1 - a) * (1 - b), q = a * (1 - b), s = (1 - a) * b, t = a * b;
    for (let c = 0; c < 3; c++) out[o + c] = src[i + c] * p + src[i + 4 + c] * q + src[i + r + c] * s + src[i + r + 4 + c] * t;
    out[o + 3] = 255;
  }
  return out;
}
