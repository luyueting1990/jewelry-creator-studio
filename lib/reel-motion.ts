/**
 * Measures a Reel instead of guessing: where the hard cuts really are, and how the camera moves around each one.
 * Works on small grey frames (no AI, no cost), so any Reel's rhythm can be copied exactly.
 */

export type GreyFrame = Uint8Array | Uint8ClampedArray;
/** How far the whole picture has moved, as a fraction of the frame, `dt` seconds from the cut. */
export type MovePoint = { dt: number; x: number; y: number };
export type ReelCut = { time: number; /** The camera's path around the cut; empty when it holds still. */ path: MovePoint[] };
export type ReelMeasure = { seconds: number; cuts: ReelCut[] };

/** Size of the frames measured: big enough to see a hand appear, small enough to be instant. */
export const GREY_W = 72;
export const GREY_H = 128;

const MAX_X = 8;
const MAX_Y = 12;
/** Movement seen before and after a cut, in seconds. */
const BEFORE = 0.65;
const AFTER = 0.35;
/** A camera that drifts less than this (of the frame) counts as still. */
const STILL = 0.015;
const MIN_SHOT = 0.25;

/** Average difference between two frames when the second is moved back by (dx, dy). */
function difference(a: GreyFrame, b: GreyFrame, w: number, h: number, dx: number, dy: number, step: number): number {
  const x0 = Math.max(0, -dx);
  const x1 = Math.min(w, w - dx);
  const y0 = Math.max(0, -dy);
  const y1 = Math.min(h, h - dy);
  let sum = 0;
  let n = 0;
  for (let y = y0; y < y1; y += step) {
    const ra = y * w;
    const rb = (y + dy) * w + dx;
    for (let x = x0; x < x1; x += step) {
      sum += Math.abs(a[ra + x] - b[rb + x]);
      n++;
    }
  }
  return n ? sum / n : 255;
}

/** Where the lowest point of a small valley really is, between whole pixels. */
function between(left: number, mid: number, right: number): number {
  const bend = left - 2 * mid + right;
  return bend > 1e-6 ? Math.max(-0.5, Math.min(0.5, (left - right) / (2 * bend))) : 0;
}

/** The camera's shift from one frame to the next, and how much of the picture changed on top of that. */
export function shift(a: GreyFrame, b: GreyFrame, w = GREY_W, h = GREY_H): { dx: number; dy: number; changed: number } {
  let best = { dx: 0, dy: 0, d: difference(a, b, w, h, 0, 0, 2) };
  for (let dy = -MAX_Y; dy <= MAX_Y; dy += 2) {
    for (let dx = -MAX_X; dx <= MAX_X; dx += 2) {
      const d = difference(a, b, w, h, dx, dy, 2);
      if (d < best.d) best = { dx, dy, d };
    }
  }
  const { dx: cx, dy: cy } = best;
  best.d = difference(a, b, w, h, cx, cy, 1);
  for (let dy = cy - 1; dy <= cy + 1; dy++) {
    for (let dx = cx - 1; dx <= cx + 1; dx++) {
      const d = difference(a, b, w, h, dx, dy, 1);
      if (d < best.d) best = { dx, dy, d };
    }
  }
  const at = (dx: number, dy: number) => difference(a, b, w, h, dx, dy, 1);
  return {
    dx: best.dx + between(at(best.dx - 1, best.dy), best.d, at(best.dx + 1, best.dy)),
    dy: best.dy + between(at(best.dx, best.dy - 1), best.d, at(best.dx, best.dy + 1)),
    changed: best.d,
  };
}

const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0;

/** Finds the hard cuts and the camera movement around them. Frames must be evenly spaced, `fps` per second. */
export function measureReel(frames: GreyFrame[], fps: number, w = GREY_W, h = GREY_H): ReelMeasure {
  const seconds = Math.round((frames.length / fps) * 100) / 100;
  if (frames.length < 3) return { seconds, cuts: [] };
  const steps = frames.slice(1).map((f, i) => shift(frames[i], f, w, h));
  const changed = steps.map((s) => s.changed);
  const reach = Math.max(2, Math.round(fps * 0.2));
  const found: number[] = [];
  changed.forEach((c, i) => {
    const near = [...changed.slice(Math.max(0, i - reach), i), ...changed.slice(i + 1, i + 1 + reach)];
    // A cut changes much more of the picture than the frames beside it; a fast camera or a dance does not.
    if (c < 12 || c < 2.6 * median(near) || c < 1.35 * Math.max(...near)) return;
    found.push(i + 1);
  });
  const starts = found.filter((f, k) => k === 0 || (f - found[k - 1]) / fps >= MIN_SHOT);
  const cuts = starts.map((f, k): ReelCut => {
    const from = Math.max(k ? starts[k - 1] : 0, f - Math.round(BEFORE * fps));
    const to = Math.min(k + 1 < starts.length ? starts[k + 1] : frames.length, f + Math.round(AFTER * fps) + 1);
    // Before the cut, the path starts at rest; after it, it ends at rest, so the shots on both sides stay in place.
    const path: MovePoint[] = [];
    let x = 0;
    let y = 0;
    for (let i = from; i < f; i++) {
      if (i > from) {
        x += steps[i - 1].dx / w;
        y += steps[i - 1].dy / h;
      }
      path.push({ dt: (i - f) / fps, x, y });
    }
    const tail: MovePoint[] = [];
    x = 0;
    y = 0;
    for (let i = to - 1; i >= f; i--) {
      tail.unshift({ dt: (i - f) / fps, x, y });
      if (i > f) {
        x -= steps[i - 1].dx / w;
        y -= steps[i - 1].dy / h;
      }
    }
    const all = [...path, ...tail].map((p) => ({ dt: Math.round(p.dt * 1000) / 1000, x: Math.round(p.x * 1e4) / 1e4, y: Math.round(p.y * 1e4) / 1e4 }));
    const biggest = Math.max(...all.map((p) => Math.hypot(p.x, p.y)));
    return { time: Math.round((f / fps) * 100) / 100, path: biggest < STILL ? [] : all };
  });
  return { seconds, cuts };
}

/** The camera movement for each join of a plan, taken from the Reel's own cuts (the nearest one in time). */
export function movesForPlan(lengths: number[], measure: ReelMeasure | null | undefined): MovePoint[][] {
  const joins = lengths.slice(0, -1).reduce<number[]>((all, s) => [...all, (all[all.length - 1] ?? 0) + s], []);
  return joins.map((at) => {
    const near = [...(measure?.cuts ?? [])].sort((a, b) => Math.abs(a.time - at) - Math.abs(b.time - at))[0];
    return near && Math.abs(near.time - at) <= 0.3 ? near.path : [];
  });
}

/** Where each shot really starts in a film made in one go: the cut found nearest to where it was asked for. */
export function shotStarts(asked: number[], measure: ReelMeasure): number[] {
  const free = [...measure.cuts];
  return asked.map((at, i) => {
    if (i === 0) return 0;
    const near = free.sort((a, b) => Math.abs(a.time - at) - Math.abs(b.time - at))[0];
    if (!near || Math.abs(near.time - at) > 0.8) return at;
    free.splice(free.indexOf(near), 1);
    return near.time;
  });
}

/** Two shots that share one frame may sit at most this far apart (of the frame) before it is a different framing. */
const NUDGE = 0.06;

/**
 * How to move the picture after a cut so that what stays in place really stays there (the same hand, the same street).
 * Nothing when the two pictures are already in line, don't match, or are too far apart to be the same frame.
 */
export function nudgeToMatch(before: GreyFrame, after: GreyFrame, w = GREY_W, h = GREY_H): { x: number; y: number } | undefined {
  const s = shift(before, after, w, h);
  const now = difference(before, after, w, h, 0, 0, 1);
  if (s.changed > now * 0.85) return undefined; // moving it doesn't clearly help
  const x = -s.dx / w;
  const y = -s.dy / h;
  if (Math.abs(x) > NUDGE || Math.abs(y) > NUDGE || Math.hypot(x, y) < 0.003) return undefined;
  return { x: Math.round(x * 1e4) / 1e4, y: Math.round(y * 1e4) / 1e4 };
}

/** The shot whose exact frame this one shares ("same frame as shot 1"), counted from 0; -1 when it says nothing like that. */
export function sharedFrame(prompt: string, i: number): number {
  const m = /same (?:frame|framing|spot|place|position) as (?:in )?(?:shot |scene )?(\d)/i.exec(prompt);
  if (m) return Number(m[1]) - 1 === i ? -1 : Number(m[1]) - 1;
  return i > 0 && /identical frame|same framing|same frame|exact(?:ly)? (?:the )?same (?:spot|place|position)/i.test(prompt) ? i - 1 : -1;
}
