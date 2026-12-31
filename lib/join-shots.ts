import type { MovePoint } from "./reel-motion";

/** One piece of the finished video: `seconds` of a clip, starting at `from`. */
export type Piece = {
  file: string;
  from: number;
  seconds: number;
  /** Name of a .cube file that gives this piece the colors of the film around it. */
  look?: string;
  /** Moves the picture a little (fraction of the frame), so what stays in place across a cut really does. */
  nudge?: { x: number; y: number };
};

/** A color table on 709 video, without shifting anything else. */
const grade = (file: string) => `scale=in_color_matrix=bt709,format=gbrp,lut3d=file=${file},scale=out_color_matrix=bt709:out_range=tv,format=yuv420p`;

/** Shifts the picture and fills the thin empty edge with its own mirror image. */
function nudged(p: Piece, w: number, h: number): string {
  const even = (n: number) => 2 * Math.round(n / 2);
  const x = even((p.nudge?.x ?? 0) * w);
  const y = even((p.nudge?.y ?? 0) * h);
  if (!x && !y) return "";
  const [cw, ch] = [w - Math.abs(x), h - Math.abs(y)];
  return `,crop=${cw}:${ch}:${Math.max(0, -x)}:${Math.max(0, -y)},pad=${w}:${h}:${Math.max(0, x)}:${Math.max(0, y)},fillborders=left=${Math.max(0, x)}:right=${Math.max(0, -x)}:top=${Math.max(0, y)}:bottom=${Math.max(0, -y)}:mode=mirror`;
}

/** The camera never moves the picture further than this (of the frame), so the zoom that hides the edges stays small. */
const MOST = 0.15;
const FPS = 30;

const r = (n: number, d = 4) => String(Math.round(n * 10 ** d) / 10 ** d);

/** A value over time as an ffmpeg expression: straight lines between points, as a balanced tree so it stays quick to read. */
export function lines(points: [number, number][]): string {
  if (points.length === 1) return r(points[0][1], 1);
  const pick = (a: number, b: number): string => {
    if (b - a === 1) {
      const [t0, v0] = points[a];
      const [t1, v1] = points[b];
      return `${r(v0, 1)}+(${r((v1 - v0) / Math.max(1e-3, t1 - t0), 1)})*clip(t-${r(t0, 3)},0,${r(t1 - t0, 3)})`;
    }
    const mid = Math.floor((a + b) / 2);
    return `if(lt(t,${r(points[mid][0], 3)}),${pick(a, mid)},${pick(mid, b)})`;
  };
  return pick(0, points.length - 1);
}

/** How far the picture has moved at time `t` of a shot: the end of the move from its first cut plus the start of the move into its last one. */
function moved(t: number, seconds: number, into: MovePoint[], out: MovePoint[], axis: "x" | "y"): number {
  const at = (path: MovePoint[], dt: number) => {
    if (!path.length || dt <= path[0].dt) return path.length && dt >= 0 ? path[0][axis] : 0;
    for (let i = 1; i < path.length; i++) {
      if (dt <= path[i].dt) {
        const a = path[i - 1];
        const b = path[i];
        return a[axis] + ((b[axis] - a[axis]) * (dt - a.dt)) / Math.max(1e-6, b.dt - a.dt);
      }
    }
    return path[path.length - 1].dt < 0 && dt > path[path.length - 1].dt && dt < 0 ? path[path.length - 1][axis] : 0;
  };
  return at(into.filter((p) => p.dt >= 0), t) + at(out.filter((p) => p.dt < 0), t - seconds);
}

/**
 * The ffmpeg filter that trims every shot to its exact length and joins them with hard cuts.
 * `moves[i]` is the camera movement measured around the Reel's cut between shot i and i + 1; it is replayed here,
 * with natural motion blur, over a slight zoom so no edge ever shows.
 * `look` is the name of a .cube file: the color vibe, given to the whole video at the end.
 */
export function joinFilter(pieces: Piece[], moves: MovePoint[][], w: number, h: number, look?: string): string {
  const all = moves.flat();
  const min = { x: Math.min(0, ...all.map((p) => p.x)), y: Math.min(0, ...all.map((p) => p.y)) };
  const max = { x: Math.max(0, ...all.map((p) => p.x)), y: Math.max(0, ...all.map((p) => p.y)) };
  const range = Math.max(max.x - min.x, max.y - min.y);
  const calm = range > MOST ? MOST / range : 1;
  const zoom = 1 + range * calm;
  const even = (n: number) => 2 * Math.ceil(n / 2);
  const zw = even(w * zoom);
  const zh = even(h * zoom);
  // The picture rests where the biggest move still has room on both sides.
  const rest = { x: (zw - w - (max.x - min.x) * calm * w) / 2 + max.x * calm * w, y: (zh - h - (max.y - min.y) * calm * h) / 2 + max.y * calm * h };
  const shots = pieces.map((p, i) => {
    const into = moves[i - 1] ?? [];
    const out = moves[i] ?? [];
    const base = `[${i}:v]trim=start=${r(p.from, 3)}:duration=${r(p.seconds, 3)},setpts=PTS-STARTPTS,fps=${FPS},scale=${w}:${h}:force_original_aspect_ratio=increase:flags=lanczos,crop=${w}:${h},setsar=1${nudged(p, w, h)}${p.look ? `,${grade(p.look)}` : ""}`;
    if (range === 0) return `${base},format=yuv420p[s${i}]`;
    const zoomed = `${base},scale=${zw}:${zh}:flags=bicubic`;
    const steps = Array.from({ length: Math.max(2, Math.ceil(p.seconds * 20) + 1) }, (_, k) => Math.min(p.seconds, k / 20));
    const track = (axis: "x" | "y", size: number) => {
      const points = steps.map((t): [number, number] => [t, rest[axis] - moved(Math.min(t, p.seconds - 1e-3), p.seconds, into, out, axis) * calm * size]);
      // Straight, still stretches need only their two ends.
      return lines(points.filter((q, k) => k === 0 || k === points.length - 1 || Math.abs(q[1] - points[k - 1][1]) > 0.05 || Math.abs(points[k + 1][1] - q[1]) > 0.05));
    };
    const cam = `crop=${w}:${h}:x='${track("x", w)}':y='${track("y", h)}'`;
    if (!into.length && !out.length) return `${zoomed},${cam},format=yuv420p[s${i}]`;
    // Four positions per frame, blended: the same blur a real camera leaves when it swings.
    return `${zoomed},fps=${FPS * 4},${cam},tmix=frames=4,fps=${FPS},format=yuv420p[s${i}]`;
  });
  return `${shots.join(";")};${pieces.map((_, i) => `[s${i}]`).join("")}concat=n=${pieces.length}:v=1:a=0${look ? `[cut];[cut]${grade(look)}` : ""}[out]`;
}
