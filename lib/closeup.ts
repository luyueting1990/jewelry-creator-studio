import sharp, { type Sharp } from "sharp";
import type { JewelryType } from "./brief";
import { clothFill, evenBorders, grow, matte, parts, patchFill, threads } from "./blend";
import { askBoth, dataUrlToPart, generateImage } from "./gemini";
import { LENGTH_QUESTION, lengthFrom, lengthInWords, lengthLine, onThisBody, readable } from "./necklace";

/**
 * Close-ups that keep the brand's REAL piece (earring, ring, bracelet or necklace).
 *
 * 1. SAM 3 marks the piece in the brand's own worn photo.
 * 2. The picture AI paints a new model and place around it, in the same framing. It always redraws the piece a
 *    little, so its version is never shown:
 * 3. SAM 3 marks the redrawn piece too, the real one is laid exactly over it, and what still sticks out is covered.
 * When the two don't line up this throws, and the user is told: a drawn piece is never a silent replacement.
 *
 * Cost on fal: one picture (about $0.15) + two SAM 3 marks (half a cent each).
 */

const SEGMENT_MODEL = process.env.FAL_SEGMENT_MODEL_3 ?? "fal-ai/sam-3/image";
const OUT_W = 864;
const OUT_H = 1536; // 9:16
const N = OUT_W * OUT_H;

async function falRun(model: string, body: unknown): Promise<Record<string, unknown>> {
  const key = process.env.FAL_KEY;
  if (!key) throw new Error("FAL_KEY is not set");
  const res = await fetch(`https://fal.run/${model}`, {
    method: "POST",
    headers: { Authorization: `Key ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(`fal ${model} error ${res.status}: ${JSON.stringify(json.detail ?? json.error ?? "").slice(0, 200)}`);
  return json;
}

async function download(url: string): Promise<Buffer> {
  if (url.startsWith("data:")) return Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
  const r = await fetch(url);
  if (!r.ok) throw new Error(`download failed ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

const dataUrl = (buf: Buffer, type: string) => `data:${type};base64,${buf.toString("base64")}`;

/** What stays where it is in the photo for each kind of jewelry. */
const WEARS: Record<JewelryType, { view: string; part: string; fixed: string }> = {
  earring: { view: "an ear wearing the earring", part: "ear", fixed: "the outline of the ear, jaw and neck, and how far down the earring hangs" },
  ring: { view: "a hand wearing the ring", part: "hand and fingers", fixed: "the outline of every finger, which way the fingers point, and the finger the ring is on" },
  bracelet: { view: "a wrist wearing the bracelet", part: "wrist and hand", fixed: "the outline and direction of the arm, wrist and hand, and how far up the arm the bracelet sits" },
  necklace: { view: "a neck wearing the necklace", part: "neck and chest", fixed: "the outline of the neck and shoulders, facing the camera just as much as now, how high the top of the clothes comes, the full length of the chain, and how far down the body the pendant hangs" },
};

type Box = { x0: number; y0: number; x1: number; y1: number };

/** Bounding box of the white pixels of a single-channel mask, or null if (almost) empty. */
function bbox(px: Buffer, w: number, h: number, least = 0.002): Box | null {
  let x0 = w, y0 = h, x1 = -1, y1 = -1, n = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (px[y * w + x] > 127) {
        n++;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  return n < w * h * least ? null : { x0, y0, x1, y1 };
}

/**
 * The 9:16 part of the photo to show: as large as the photo (or `tallest`) allows, around `kept`, and always with the
 * whole piece in it. A wide necklace or a long earring can need more than the photo has: then the window goes past its edge.
 */
export function frameAround(W: number, H: number, kept: Box, piece: Box, tallest = H) {
  let cw = W, ch = (W * 16) / 9;
  if (ch > H) { ch = H; cw = (H * 9) / 16; }
  if (ch > tallest) { cw *= tallest / ch; ch = tallest; }
  const mx = (piece.x1 - piece.x0 + 1) * 0.08, my = (piece.y1 - piece.y0 + 1) * 0.05;
  const x0 = Math.max(0, piece.x0 - mx), x1 = Math.min(W, piece.x1 + 1 + mx);
  const y0 = Math.max(0, piece.y0 - my), y1 = Math.min(H, piece.y1 + 1 + my);
  const grow = Math.max(1, (x1 - x0) / cw, (y1 - y0) / ch);
  cw *= grow;
  ch *= grow;
  const place = (size: number, full: number, middle: number, a: number, b: number) => {
    if (size > full) return (full - size) / 2;
    const inside = Math.max(b - size, Math.min(a, middle - size / 2)); // the whole piece stays in
    return Math.max(0, Math.min(full - size, inside));
  };
  return {
    left: Math.round(place(cw, W, (kept.x0 + kept.x1) / 2, x0, x1)),
    top: Math.round(place(ch, H, (kept.y0 + kept.y1) / 2, y0, y1)),
    width: Math.round(cw),
    height: Math.round(ch),
  };
}

/** Cuts the window out; where it goes past the photo's edge, the edge is stretched (the AI paints that part). */
async function cut(image: Sharp, W: number, H: number, r: { left: number; top: number; width: number; height: number }, edge: "copy" | "background") {
  const left = Math.max(0, r.left), top = Math.max(0, r.top);
  const width = Math.min(W, r.left + r.width) - left, height = Math.min(H, r.top + r.height) - top;
  const inside = await image.extract({ left, top, width, height }).png().toBuffer();
  const pad = { left: left - r.left, top: top - r.top, right: r.width - width - (left - r.left), bottom: r.height - height - (top - r.top) };
  const whole = await sharp(inside).extend({ ...pad, extendWith: edge, background: "black" }).png().toBuffer();
  return sharp(whole).resize(OUT_W, OUT_H, { fit: "fill" }).png().toBuffer();
}

/** Marks every part of the piece (a front-and-back earring is two parts) as a 0/255 picture; null when there is none. */
async function mark(image: Buffer, type: JewelryType | "arm" | "person", w: number, h: number): Promise<{ px: Buffer; box: Box } | null> {
  const out = await falRun(SEGMENT_MODEL, { image_url: dataUrl(image, "image/png"), prompt: type, apply_mask: false, return_multiple_masks: true, max_masks: 6, include_scores: true, sync_mode: true });
  const scores = Array.isArray(out.scores) ? (out.scores as number[]) : [];
  const found: { px: Buffer; box: Box; size: number }[] = [];
  for (const [i, m] of ((out.masks as { url?: string }[] | undefined) ?? []).entries()) {
    if (!m.url || (typeof scores[i] === "number" && scores[i] < 0.4)) continue;
    const px = await sharp(await download(m.url)).removeAlpha().resize(w, h, { fit: "fill" }).extractChannel(0).threshold(128).raw().toBuffer();
    const box = bbox(px, w, h, 0.0001);
    if (box) found.push({ px, box, size: (box.x1 - box.x0) * (box.y1 - box.y0) });
  }
  if (!found.length) return null;
  // The biggest one, and the parts right next to it. Jewelry on the other ear or hand is not this piece.
  found.sort((a, b) => b.size - a.size);
  const all = { ...found[0].box };
  const px = Buffer.from(found[0].px);
  for (const f of found.slice(1)) {
    const near = 0.35 * Math.max(all.x1 - all.x0, all.y1 - all.y0);
    if (f.box.x0 > all.x1 + near || f.box.x1 < all.x0 - near || f.box.y0 > all.y1 + near || f.box.y1 < all.y0 - near) continue;
    for (let i = 0; i < px.length; i++) if (f.px[i]) px[i] = 255;
    all.x0 = Math.min(all.x0, f.box.x0); all.y0 = Math.min(all.y0, f.box.y0);
    all.x1 = Math.max(all.x1, f.box.x1); all.y1 = Math.max(all.y1, f.box.y1);
  }
  return { px, box: all };
}

const gray = (px: Buffer) => sharp(px, { raw: { width: OUT_W, height: OUT_H, channels: 1 } });
/** Point c of the photo goes to point t of the new picture, scaled and turned (radians, clockwise). */
type Fit = { scale: number; turn: number; cx: number; cy: number; tx: number; ty: number; score: number };

/** How far the piece may turn: a ring or a bracelet turns with the hand, an earring or a necklace hangs straight down. */
const MAX_TURN: Record<JewelryType, number> = { ring: 180, bracelet: 180, earring: 10, necklace: 10 };

/**
 * How to scale, turn and move the real piece (mask a, photo aRgb) so it sits like the redrawn one (mask b, picture bRgb).
 * All are OUT_W × OUT_H. The shape gives the place; the colors tell which way a round piece is turned.
 * Thin wires and threads hardly overlap until they are almost in place, so it starts with blurred shapes, then sharp ones.
 */
async function fitOver(a: Buffer, aRgb: Buffer, b: Buffer, bRgb: Buffer, maxTurn: number): Promise<Fit> {
  const middle = (m: Buffer) => {
    let n = 0, x = 0, y = 0, r = 0;
    for (let i = 0; i < N; i++) if (m[i] > 127) { n++; x += i % OUT_W; y += (i / OUT_W) | 0; }
    x /= n; y /= n;
    for (let i = 0; i < N; i++) if (m[i] > 127) r += ((i % OUT_W) - x) ** 2 + (((i / OUT_W) | 0) - y) ** 2;
    return { x, y, r: Math.sqrt(r / n) };
  };
  const A = middle(a), B = middle(b), start = B.r / A.r;
  const grid = (mask: Buffer, rgb: Buffer, m: { x: number; y: number }, unit: number, blur: number, G: number) => {
    const mean = [0, 0, 0], f = [0, 1, 2, 3].map(() => new Float32Array(G * G));
    let n = 0, dev = 0;
    for (let i = 0; i < N; i++) if (mask[i] > 127) { n++; for (let c = 0; c < 3; c++) mean[c] += rgb[i * 3 + c]; }
    for (let c = 0; c < 3; c++) mean[c] /= n;
    const k = Math.max(1, Math.ceil(unit));
    for (let v = 0; v < G; v++) for (let u = 0; u < G; u++) for (let y = 0; y < k; y++) for (let x = 0; x < k; x++) {
      const X = Math.round(m.x + (u + (x + 0.5) / k - G / 2) * unit), Y = Math.round(m.y + (v + (y + 0.5) / k - G / 2) * unit), i = Y * OUT_W + X;
      if (X < 0 || Y < 0 || X >= OUT_W || Y >= OUT_H || mask[i] < 128) continue;
      f[0][v * G + u] += 1 / (k * k);
      for (let c = 0; c < 3; c++) f[c + 1][v * G + u] += (rgb[i * 3 + c] - mean[c]) / (k * k);
    }
    for (let c = 1; c < 4; c++) for (const v of f[c]) dev += v * v;
    const same = Math.sqrt(dev / (G * G)) || 1;
    for (let c = 1; c < 4; c++) for (let i = 0; i < G * G; i++) f[c][i] /= same;
    return f.map((v) => smooth(v, G, blur));
  };
  // Both pieces go on a small grid of G × G points: rough first, for every way it can be turned, then finer.
  // x and y count in parts of the piece's size, so they stay right when the grid changes.
  let few: { s: number; t: number; x: number; y: number; v: number }[] = [];
  for (const [G, blur, turns, steps] of [
    [64, 1.4, true, [[0.05, 6, 0.1], [0.025, 3, 0.05]]],
    [128, 1.8, false, [[0.025, 4, 0.06], [0.012, 2, 0.03]]],
    [128, 0.8, false, [[0.012, 2, 0.03], [0.006, 1, 0.015], [0.003, 0.5, 0.0075]]],
  ] as [number, number, boolean, [number, number, number][]][]) {
    const step = Math.max(0.5, B.r / (G * 0.1875)), one = B.r / step;
    const [fa, fb] = [grid(a, aRgb, A, step / start, blur, G), grid(b, bRgb, B, step, blur, G)];
    const pts: number[] = [];
    for (let i = 0; i < G * G; i++) if (fa[0][i] > 0.02) pts.push(i);
    const energy = (f: Float32Array[], from: number, to: number) => { let e = 0; for (let c = from; c < to; c++) for (const v of f[c]) e += v * v; return Math.sqrt(e) || 1; };
    const [ma, mb, ca, cb] = [energy(fa, 0, 1), energy(fb, 0, 1), energy(fa, 1, 4), energy(fb, 1, 4)];
    const score = (s: number, t: number, x: number, y: number) => {
      const cos = Math.cos((t * Math.PI) / 180) * s, sin = Math.sin((t * Math.PI) / 180) * s;
      let shape = 0, color = 0;
      for (const i of pts) {
        const u = (i % G) - G / 2, v = ((i / G) | 0) - G / 2;
        const X = u * cos - v * sin + x * one + G / 2, Y = u * sin + v * cos + y * one + G / 2;
        const X0 = Math.floor(X), Y0 = Math.floor(Y);
        if (X0 < 0 || Y0 < 0 || X0 >= G - 1 || Y0 >= G - 1) continue;
        const fx = X - X0, fy = Y - Y0, j = Y0 * G + X0;
        for (let c = 0; c < 4; c++) {
          const w = fb[c], at = (w[j] * (1 - fx) + w[j + 1] * fx) * (1 - fy) + (w[j + G] * (1 - fx) + w[j + G + 1] * fx) * fy;
          if (c) color += fa[c][i] * at; else shape += fa[c][i] * at;
        }
      }
      // What hangs, hangs: such a piece only turns when that is clearly a better match.
      return (s * (shape / (ma * mb) + 0.5 * (color / (ca * cb)))) / 1.5 - (maxTurn < 90 ? 0.003 * Math.abs(t) : 0);
    };
    const climb = (from: (typeof few)[number], list: [number, number, number][]) => {
      let top = { ...from, v: score(from.s, from.t, from.x, from.y) };
      for (const [ds, dt, dm] of list) for (let moved = true, n = 0; moved && n < 12; n++) {
        moved = false;
        const c = top;
        for (const [s, t, x, y] of [[ds, 0, 0, 0], [-ds, 0, 0, 0], [0, dt, 0, 0], [0, -dt, 0, 0], [0, 0, dm, 0], [0, 0, -dm, 0], [0, 0, 0, dm], [0, 0, 0, -dm]]) {
          const q = { s: c.s * (1 + s), t: c.t + t, x: c.x + x, y: c.y + y };
          if (Math.abs(q.t) > maxTurn && maxTurn < 180) continue;
          const v = score(q.s, q.t, q.x, q.y);
          if (v > top.v + 1e-6) { top = { ...q, v }; moved = true; }
        }
      }
      return top;
    };
    if (turns) {
      const tries: number[] = maxTurn >= 180 ? Array.from({ length: 24 }, (_, i) => i * 15 - 180) : [0];
      const ways = tries.map((t) => climb({ s: 1, t, x: 0, y: 0, v: 0 }, steps)).sort((p, q) => q.v - p.v);
      // A round piece looks a little alike in many ways: keep the best few that really differ, and look closer.
      for (const w of ways) if (few.length < 4 && few.every((f) => Math.abs(((w.t - f.t + 540) % 360) - 180) > 12)) few.push(w);
    } else {
      few = few.map((f) => climb(f, steps));
      few = [few.reduce((p, q) => (q.v > p.v ? q : p))];
    }
  }
  const best = few[0];
  return { scale: best.s * start, turn: (best.t * Math.PI) / 180, cx: A.x, cy: A.y, tx: B.x + best.x * B.r, ty: B.y + best.y * B.r, score: best.v };
}

/** Blurs a small square grid. */
function smooth(src: Float32Array, n: number, sigma: number): Float32Array {
  const r = Math.ceil(sigma * 2.5), k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)));
  const sum = k.reduce((a, b) => a + b, 0);
  const pass = (v: Float32Array, along: number, across: number) => {
    const out = new Float32Array(v.length);
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
      let t = 0;
      for (let d = -r; d <= r; d++) if (b + d >= 0 && b + d < n) t += v[a * across + (b + d) * along] * k[d + r];
      out[a * across + b * along] = t / sum;
    }
    return out;
  };
  return pass(pass(src, 1, n), n, 1);
}

/** Where a point of the photo goes. */
function moved(f: Fit, x: number, y: number): { x: number; y: number } {
  const c = Math.cos(f.turn) * f.scale, s = Math.sin(f.turn) * f.scale;
  return { x: f.tx + (x - f.cx) * c - (y - f.cy) * s, y: f.ty + (x - f.cx) * s + (y - f.cy) * c };
}

/** Applies a fit to a picture of OUT_W × OUT_H, returning raw pixels of the same size (empty parts are black). `only`: the pixels that are needed. */
async function moveBy(image: Buffer, channels: 1 | 3, f: Fit, only?: Uint8Array): Promise<Buffer> {
  const w = Math.max(8, Math.round(OUT_W * f.scale)), h = Math.max(8, Math.round(OUT_H * f.scale));
  const { data, info } = await sharp(image, { raw: { width: OUT_W, height: OUT_H, channels } }).resize(w, h, { fit: "fill" }).toColourspace(channels === 1 ? "b-w" : "srgb").raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(N * channels), cos = Math.cos(f.turn), sin = Math.sin(f.turn), q = info.channels;
  const sx = w / OUT_W, sy = h / OUT_H;
  // Turning mixes neighbouring pixels a little; four by four keeps it sharp. Without a turn, whole pixels stay as they are.
  const cubic = (t: number) => { const a = Math.abs(t); return a < 1 ? 1.5 * a ** 3 - 2.5 * a * a + 1 : a < 2 ? -0.5 * a ** 3 + 2.5 * a * a - 4 * a + 2 : 0; };
  // A mask is mostly empty: only the part with something in it is worth the work.
  let x0 = 0, x1 = w, y0 = 0, y1 = h;
  if (channels === 1) { x0 = w; x1 = 0; y0 = h; y1 = 0; for (let i = 0; i < w * h; i++) if (data[i * q]) { const x = i % w, y = (i / w) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
  for (let y = 0; y < OUT_H; y++) for (let x = 0; x < OUT_W; x++) {
    if (only && !only[y * OUT_W + x]) continue;
    const dx = x - f.tx, dy = y - f.ty;
    let X = f.cx * sx + dx * cos + dy * sin, Y = f.cy * sy - dx * sin + dy * cos;
    if (!f.turn) { X = Math.round(X); Y = Math.round(Y); }
    if (X < 1 || Y < 1 || X >= w - 2 || Y >= h - 2 || X < x0 - 2 || X > x1 + 2 || Y < y0 - 2 || Y > y1 + 2) continue;
    const X0 = Math.floor(X), Y0 = Math.floor(Y);
    for (let c = 0; c < channels; c++) {
      let t = 0;
      if (!f.turn) t = data[(Y0 * w + X0) * q + c];
      else for (let j = -1; j < 3; j++) for (let i = -1; i < 3; i++) t += data[((Y0 + j) * w + X0 + i) * q + c] * cubic(X - X0 - i) * cubic(Y - Y0 - j);
      out[(y * OUT_W + x) * channels + c] = Math.max(0, Math.min(255, Math.round(t)));
    }
  }
  return out;
}

/** A 0/255 mask from a cut-out picture of OUT_W × OUT_H. */
async function binary(png: Buffer): Promise<Buffer> {
  const px = await sharp(png).greyscale().threshold(128).extractChannel(0).raw().toBuffer();
  const all = parts(px, OUT_W, OUT_H), n = all.reduce((t, p) => t + p.px.length, 0);
  for (const p of all) if (p.px.length < n * 0.001 + 4) for (const i of p.px) px[i] = 0; // stray specks
  return px;
}

/** An earring hangs under the ear, so the window leaves room above it. */
const aroundOf = (type: JewelryType, b: Box, h: number): Box =>
  type === "earring" ? { ...b, y0: Math.max(0, b.y0 - Math.max((b.y1 - b.y0) * 0.9, h * 0.1)) } : b;

/** The middle of the top of a piece: where an earring goes through the ear. */
function topOf(mask: Buffer, b: Box): { x: number; y: number } {
  let x = 0, n = 0;
  for (let y = b.y0; y <= b.y0 + (b.y1 - b.y0) * 0.06; y++) for (let X = b.x0; X <= b.x1; X++) if (mask[y * OUT_W + X] > 127) { x += X; n++; }
  return { x: n ? x / n : (b.x0 + b.x1) / 2, y: b.y0 };
}

/**
 * A front-and-back earring has a part that hangs from behind the earlobe. The new ear has another shape, so that part is
 * moved up by a few pixels until it reaches the new lobe, and what would lie on top of the lobe is hidden behind it.
 */
function tuckBehindEar(color: Buffer, alpha: Buffer, mask: Buffer, drawn: Buffer, size: number) {
  const big = (m: Buffer) => { const all = parts(m, OUT_W, OUT_H), n = all.reduce((t, p) => t + p.px.length, 0); return all.filter((p) => p.px.length > n * 0.12).sort((a, b) => a.top - b.top); };
  const mine = big(mask), theirs = big(drawn);
  if (mine.length !== 2 || theirs.length !== 2) return;
  const part = mine[1], lobe = theirs[1].top;
  const up = Math.round(Math.max(0, Math.min(size * 0.07, part.top - lobe + 3)));
  // The part with the soft pixels right next to it.
  const near = new Uint8Array(N);
  part.px.forEach((i) => (near[i] = 255));
  const all = grow(near, OUT_W, OUT_H, 3);
  for (let i = 0; i < N; i++) {
    const from = i + up * OUT_W;
    const was = all[i] > 127, now = from < N && all[from] > 127;
    if (!was && !now) continue;
    alpha[i] = now && ((i / OUT_W) | 0) >= lobe ? alpha[from] : 0;
    if (now) for (let c = 0; c < 3; c++) color[i * 3 + c] = color[from * 3 + c];
  }
}

/**
 * An open cuff or a wrap ring shows two ends, and how they stand depends on the wrist. Each end moves a few pixels and
 * turns a little, as it would on that wrist, so it still runs to the edge of it. The ends themselves are never bent.
 */
async function seatEnds(color: Buffer, alpha: Buffer, mask: Buffer, drawn: Buffer, scene: Buffer, body: Buffer | null, size: number) {
  const big = (m: Buffer) => { const all = parts(m, OUT_W, OUT_H), n = all.reduce((t, p) => t + p.px.length, 0); return all.filter((p) => p.px.length > n * 0.06); };
  const mine = big(mask), theirs = big(drawn);
  if (mine.length < 2 || mine.length !== theirs.length) return;
  type At = { x: number; y: number };
  const at = (i: number): At => ({ x: i % OUT_W, y: (i / OUT_W) | 0 });
  const middle = (px: number[]) => { let x = 0, y = 0; for (const i of px) { x += i % OUT_W; y += (i / OUT_W) | 0; } return { x: x / px.length, y: y / px.length }; };
  const furthest = (px: number[], o: At) => { let d = -1, r = o; for (const i of px) { const q = at(i), e = Math.hypot(q.x - o.x, q.y - o.y); if (e > d) { d = e; r = q; } } return r; };
  // Of its two tips, the one that runs behind the wrist is where skin and background meet. That one has to fit; the free one may lie a bit further.
  const contrast = (o: At) => {
    const t: number[] = [], r = Math.round(size * 0.07);
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) { const X = o.x + x, Y = o.y + y, i = Y * OUT_W + X; if (X >= 0 && Y >= 0 && X < OUT_W && Y < OUT_H && x * x + y * y <= r * r && drawn[i] < 128) t.push(scene[i * 3] * 0.3 + scene[i * 3 + 1] * 0.59 + scene[i * 3 + 2] * 0.11 + (scene[i * 3] - scene[i * 3 + 2]) * 1.5); }
    t.sort((a, b) => a - b);
    return t.length ? t[(t.length * 0.9) | 0] - t[(t.length * 0.1) | 0] : 0;
  };
  const free = new Set(theirs), moves: { near: Uint8Array; fit: Fit }[] = [];
  for (const p of mine) {
    const a = middle(p.px), t = [...free].map((q) => ({ q, c: middle(q.px) })).sort((m, n) => Math.hypot(m.c.x - a.x, m.c.y - a.y) - Math.hypot(n.c.x - a.x, n.c.y - a.y))[0];
    if (Math.hypot(t.c.x - a.x, t.c.y - a.y) > size * 0.2) return; // not the same two ends
    free.delete(t.q);
    const there = new Uint8Array(N), near = new Uint8Array(N);
    for (const i of t.q.px) there[i] = 255;
    for (const i of p.px) near[i] = 255;
    const wide = grow(there, OUT_W, OUT_H, Math.max(2, Math.round(size * 0.012)));
    const tips = furthest(p.px, a), tip2 = furthest(p.px, tips), theirTip = furthest(t.q.px, t.c), theirTip2 = furthest(t.q.px, theirTip);
    const gap = (u: At, v: At) => Math.hypot(u.x - v.x, u.y - v.y);
    const pairs: [At, At][] = gap(tips, theirTip) + gap(tip2, theirTip2) <= gap(tips, theirTip2) + gap(tip2, theirTip) ? [[tips, theirTip], [tip2, theirTip2]] : [[tips, theirTip2], [tip2, theirTip]];
    const edge = pairs.map(([, v]) => contrast(v)), heavy = edge.map((v) => (v > 20 && v === Math.max(...edge) && v > 1.3 * Math.min(...edge) ? 12 : 0.3));
    const some = p.px.filter((_, k) => k % Math.max(1, Math.floor(p.px.length / 900)) === 0).map(at);
    const go = (q: At, dx: number, dy: number, r: number) => { const c = Math.cos(r), s = Math.sin(r); return { x: a.x + dx + (q.x - a.x) * c - (q.y - a.y) * s, y: a.y + dy + (q.x - a.x) * s + (q.y - a.y) * c }; };
    const score = (dx: number, dy: number, r: number) => {
      let n = 0;
      for (const q of some) { const w = go(q, dx, dy, r), x = Math.round(w.x), y = Math.round(w.y); if (x >= 0 && y >= 0 && x < OUT_W && y < OUT_H && wide[y * OUT_W + x] > 127) n++; }
      const off = pairs.reduce((m, [u, v], k) => m + heavy[k] * gap(go(u, dx, dy, r), v), 0);
      return n / some.length - off / size - Math.abs(r) * 0.3;
    };
    let best = { dx: 0, dy: 0, r: 0, v: score(0, 0, 0) };
    const reach = size * 0.15, most = (14 * Math.PI) / 180;
    for (const [d, q] of [[reach / 3, most / 3], [reach / 8, most / 8], [2, 0.01], [1, 0.005]]) for (let moving = true, n = 0; moving && n < 20; n++) {
      moving = false;
      const c = best;
      for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const r of [-1, 0, 1]) {
        const m = { dx: c.dx + x * d, dy: c.dy + y * d, r: c.r + r * q };
        if (Math.hypot(m.dx, m.dy) > reach || Math.abs(m.r) > most) continue;
        const v = score(m.dx, m.dy, m.r);
        if (v > best.v + 1e-5) { best = { ...m, v }; moving = true; }
      }
    }
    // And it ends at the wrist, not in the air beside it: the last few pixels go to the nearest skin.
    const k = heavy.indexOf(12);
    if (k >= 0 && body) {
      const tip = go(pairs[k][0], best.dx, best.dy, best.r), on = (x: number, y: number) => x >= 0 && y >= 0 && x < OUT_W && y < OUT_H && body[Math.round(y) * OUT_W + Math.round(x)] > 127;
      search: for (let d = 0; d <= size * 0.12; d++) for (let a = 0; a < 32; a++) {
        const x = Math.cos((a * Math.PI) / 16), y = Math.sin((a * Math.PI) / 16);
        if (!on(tip.x + x * d, tip.y + y * d)) continue;
        if (d > 1) best = { ...best, dx: best.dx + x * (d + 3), dy: best.dy + y * (d + 3) };
        break search;
      }
    }
    moves.push({ near: grow(near, OUT_W, OUT_H, 3), fit: { scale: 1, turn: Math.abs(best.r) < 0.004 ? 0 : best.r, cx: a.x, cy: a.y, tx: a.x + best.dx, ty: a.y + best.dy, score: 1 } });
  }
  const made = await Promise.all(moves.map(async ({ near, fit }) => { const a = await moveBy(Buffer.from(alpha.map((v, i) => (near[i] > 127 ? v : 0))), 1, fit); return { a, c: await moveBy(Buffer.from(color), 3, fit, a) }; }));
  for (const { near } of moves) for (let i = 0; i < N; i++) if (near[i] > 127) alpha[i] = 0;
  for (const m of made) for (let i = 0; i < N; i++) if (m.a[i] > alpha[i]) { alpha[i] = m.a[i]; for (let c = 0; c < 3; c++) color[i * 3 + c] = m.c[i * 3 + c]; }
}

/** The two sides of a chain above a pendant: for each row, from the pendant up, where the chain's middle is. */
function chainSides(mask: Buffer, size: number): { pendant: Uint8Array; low: number; x: number; sides: Map<number, number>[] } | null {
  const k = Math.max(5, Math.round(size * 0.012)), all = mask.reduce((t, v) => t + (v > 127 ? 1 : 0), 0);
  const body = parts(grow(grow(mask, OUT_W, OUT_H, -k), OUT_W, OUT_H, k + 1), OUT_W, OUT_H)[0];
  if (!body || body.px.length < all * 0.25) return null; // no pendant: a collar, a strand of beads or a plain chain
  const pendant = new Uint8Array(N);
  let top = OUT_H, low = 0, x = 0;
  for (const i of body.px) { pendant[i] = 255; const y = (i / OUT_W) | 0; top = Math.min(top, y); low = Math.max(low, y); x += i % OUT_W; }
  x /= body.px.length;
  const runs = (y: number) => { const r: number[][] = []; for (let X = 0, on = -1; X <= OUT_W; X++) { const v = X < OUT_W && mask[y * OUT_W + X] > 127 && pendant[y * OUT_W + X] < 128; if (v && on < 0) on = X; if (!v && on >= 0) { r.push([on, X - 1]); on = -1; } } return r; };
  // The first row above the pendant in which the two sides are apart and thin, and stay that way.
  const two = (y: number) => { const r = runs(y); return r.length === 2 && r.every(([a, b]) => b - a < k * 2) && r[1][0] - r[0][1] > 4 ? r : null; };
  let y0 = -1, from: number[][] = [];
  for (let y = Math.min(OUT_H - 1, top + k * 2), row = 0; y > Math.max(1, top - size * 0.25); y--) {
    row = two(y) ? row + 1 : 0;
    if (row === 16) { y0 = y + 15; from = two(y0) as number[][]; break; }
  }
  if (y0 < 0) return null;
  const sides = from.map(([a, b]) => {
    const line = new Map<number, number>([[y0, (a + b) / 2]]);
    let at = (a + b) / 2, lost = 0, slope = 0;
    for (let y = y0 - 1; y >= 0 && lost < 14; y--) {
      const r = runs(y).filter(([c, d]) => d - c < k * 3).map(([c, d]) => (c + d) / 2).filter((m) => Math.abs(m - at - slope) < 5 + lost).sort((m, n) => Math.abs(m - at - slope) - Math.abs(n - at - slope))[0];
      if (r === undefined) { lost++; at += slope; continue; }
      lost = 0;
      slope = slope * 0.9 + (r - at) * 0.1;
      at = r;
      line.set(y, r);
    }
    return line;
  });
  return sides.every((l) => l.size > 12) ? { pendant, low, x, sides } : null;
}

/**
 * Hangs a necklace on the new body: the pendant as it is, at `low` and in the size that fits her, and the real chain from
 * there to where the new picture's chain comes out from under the hair or from behind the neck. A chain hangs straight
 * between those two points, so it may run a little steeper than in the photo; it never lies over her hair or face.
 */
async function hang(photo: Buffer, color: Uint8Array, alpha: Uint8Array, mask: Buffer, drawn: Buffer, fit: Fit, size: number, place: { low: number; scale: number } | null): Promise<{ real: Buffer; keep: Buffer; old: Uint8Array } | null> {
  const mine = chainSides(mask, size), theirs = chainSides(drawn, size);
  if (!mine || !theirs) return null;
  const scale = place ? Math.max(fit.scale * 0.6, Math.min(fit.scale * 1.25, place.scale)) : fit.scale;
  const to: Fit = { ...fit, scale, turn: 0, cx: mine.x, cy: mine.low, tx: theirs.x, ty: place ? place.low * OUT_H : theirs.low };
  const [real, keep, whole, own] = [await moveBy(Buffer.from(color), 3, to), await moveBy(Buffer.from(alpha), 1, to), await moveBy(Buffer.from(photo), 3, to), await moveBy(Buffer.from(mine.pendant), 1, to)];
  const body = grow(own, OUT_W, OUT_H, 2), g = (y: number) => (y - to.cy) * scale + to.ty, h = (Y: number) => (Y - to.ty) / scale + to.cy;
  const start = Math.round(g(Math.max(...mine.sides.map((l) => Math.max(...l.keys())))));
  for (let i = 0; i < N; i++) if (((i / OUT_W) | 0) <= start && body[i] < 128) keep[i] = 0;
  const px = (x: number, y: number, c: number) => whole[(Math.max(0, Math.min(OUT_H - 1, Math.round(y))) * OUT_W + Math.max(0, Math.min(OUT_W - 1, Math.round(x)))) * 3 + c];

  // What the chain looks like: in each row its purest pixel, and how wide it is where it stands out clearly.
  const rows: { side: number; y: number; x: number; f: number[]; far: number; up: boolean }[] = [], widths: number[] = [];
  mine.sides.forEach((line, side) => {
    for (let y = start; y >= 2; y--) {
      const k = Math.round(h(y)), m = line.get(k) ?? line.get(k - 1) ?? line.get(k + 1);
      if (m === undefined) { if (rows.length && y < start - 20) break; continue; }
      const x = (m - to.cx) * scale + to.tx, b = [0, 1, 2].map((c) => (px(x - 8, y, c) + px(x - 7, y, c) + px(x + 7, y, c) + px(x + 8, y, c)) / 4);
      let far = -1, best = 0;
      for (let d = -2; d <= 2; d++) { const e = Math.hypot(...b.map((v, c) => px(x + d, y, c) - v)) - Math.abs(d) * 4; if (e > far) { far = e; best = d; } }
      const peak = [0, 1, 2].map((c) => px(x + best, y, c)), f = peak.map((v, c) => (v * 2 + px(x + best - 1, y, c) + px(x + best + 1, y, c)) / 4);
      const len = peak.reduce((t, v, c) => t + (v - b[c]) ** 2, 0) || 1;
      if (far > 70) { let w = 0; for (let d = -5; d <= 5; d++) w += Math.max(0, Math.min(1, peak.reduce((t, v, c) => t + (px(x + d, y, c) - b[c]) * (v - b[c]), 0) / len)); widths.push(w); }
      rows.push({ side, y, x, f, far, up: peak[0] + peak[1] + peak[2] > b[0] + b[1] + b[2] });
    }
  });
  const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1];
  // Only rows in which the chain is the bright thing: next to skin, the darkest pixel can be a shadow.
  const lum = (v: number[]) => v[0] * 0.3 + v[1] * 0.59 + v[2] * 0.11;
  const shiny = rows.filter((r) => r.far > 70 && r.up), typical = shiny.length ? median(shiny.map((r) => lum(r.f))) : 0;
  const clear = shiny.filter((r) => lum(r.f) > typical * 0.72);
  const good = clear.length > 20 ? clear : rows;
  if (good.length < 10) return null;
  const tone = [0, 1, 2].map((c) => median(good.map((r) => r.f[c]))), width = Math.max(1.6, Math.min(8, widths.length > 10 ? median(widths) : 2.5));
  for (const side of [0, 1]) {
    const own = rows.filter((r) => r.side === side), seen = clear.filter((r) => r.side === side), texture = seen.length > 30 ? seen : good, line = theirs.sides[side];
    const end = Math.min(...line.keys()), endX = line.get(end) as number;
    if (own.length < 10 || end >= start - 4) return null;
    const x0 = own[0].x, last = own[own.length - 1], lean = (own[Math.max(0, own.length - 60)].x - last.x) / Math.max(1, own[Math.max(0, own.length - 60)].y - last.y);
    const xOf = (y: number) => { const r = own[Math.min(own.length - 1, Math.max(0, start - y))]; return r && r.y - y < 3 ? r.x : last.x - lean * (last.y - y); };
    const smooth = (y: number) => { let t = 0; for (let d = -6; d <= 6; d++) t += xOf(Math.min(start, y + d)); return t / 13; };
    const shift = endX - smooth(end), path = (y: number) => smooth(y) + shift * ((start - y) / (start - end)) + (y > start - 8 ? (x0 - smooth(start)) * ((y - start + 8) / 8) : 0);
    for (let y = end; y <= start; y++) {
      // Its real links, from where they are clearly seen: over skin, gold and skin are too much alike to tell apart.
      const n = texture.length, turn = (start - y) % (2 * n), k = turn < n ? turn : 2 * n - 1 - turn, near = texture.slice(Math.max(0, k - 30), k + 31), r = texture[k];
      const light = [0, 1, 2].map((c) => Math.max(0.4, Math.min(2.5, tone[c] / (median(near.map((q) => q.f[c])) || 1))));
      const x = path(y), slope = path(Math.min(start, y + 3)) - path(Math.max(end, y - 3)), flat = 1 / Math.hypot(1, slope / 6);
      for (let X = Math.floor(x - 8); X <= x + 8; X++) {
        const a = Math.max(0, Math.min(1, width / 2 + 0.5 - Math.abs(X - x) * flat)) * Math.min(1, (y - end + 1) / 8), i = y * OUT_W + X;
        if (X < 0 || X >= OUT_W || body[i] > 127 || a * 255 <= keep[i]) continue;
        keep[i] = Math.round(a * 255);
        // Rounder than flat: at its sides a chain is a little darker, and deeper in its own color.
        const side = 1 + 0.55 * Math.min(1, (Math.abs(X - x) * flat) / (width / 2)) ** 2;
        for (let c = 0; c < 3; c++) real[i * 3 + c] = Math.round(255 * Math.min(1, Math.max(0, (r.f[c] * light[c]) / 255)) ** side);
      }
    }
  }
  return { real, keep, old: theirs.pendant };
}

/**
 * The light of the new place: a piece from a bright studio photo looks pasted on in warm shade. Only how bright it is
 * follows the version the AI drew there, and only part of the way: its colors, black and white points stay its own.
 */
function inThisLight(color: Buffer, alpha: Buffer, scene: Buffer, drawn: Buffer) {
  const bright = (px: Buffer, m: Buffer) => { let t = 0, n = 0; for (let i = 0; i < N; i++) if (m[i] > 200) { t += px[i * 3] * 0.3 + px[i * 3 + 1] * 0.59 + px[i * 3 + 2] * 0.11; n++; } return n ? t / n / 255 : 0; };
  const own = bright(color, alpha), there = bright(scene, drawn);
  if (!own || !there || own > 0.97 || there > 0.97) return;
  const bend = Math.max(0.85, Math.min(1.7, 1 + (Math.log(there) / Math.log(own) - 1) * 0.7));
  // A chain is so thin that it is mostly glints: darker, it would get lost on the skin.
  const solid = grow(grow(Uint8Array.from(alpha), OUT_W, OUT_H, -2), OUT_W, OUT_H, 4);
  const curve = Array.from({ length: 256 }, (_, v) => (v / 255) ** bend * 255);
  for (let i = 0; i < N; i++) if (alpha[i] && solid[i] > 127) {
    const k = i * 3, l = color[k] * 0.3 + color[k + 1] * 0.59 + color[k + 2] * 0.11, g = l < 1 ? 1 : curve[Math.round(l)] / l;
    for (let c = 0; c < 3; c++) color[k + c] = Math.max(0, Math.min(255, Math.round(color[k + c] * g)));
  }
}

/**
 * Lays the real piece from the photo over the one the AI drew, and covers what sticks out of it.
 * Everything is OUT_W × OUT_H (`blown`: how many times the photo was enlarged for that); returns raw RGB pixels. Throws when the two are not the same piece in the same pose.
 */
export async function layOver(photoPng: Buffer, realMask: Buffer, scenePng: Buffer, drawn: Buffer, type: JewelryType, blown = 1, place: { low: number; scale: number } | null = null, body: Buffer | null = null, seen: { keep?: Buffer } = {}): Promise<Buffer> {
  const realBox = bbox(realMask, OUT_W, OUT_H, 0.0001), drawnBox = bbox(drawn, OUT_W, OUT_H, 0.0001);
  if (!realBox || !drawnBox) throw new Error(`Couldn't find the ${type}`);
  const photoRaw = await sharp(photoPng).removeAlpha().raw().toBuffer(), scene = await sharp(scenePng).removeAlpha().raw().toBuffer();
  const fit = await fitOver(realMask, photoRaw, drawn, scene, MAX_TURN[type]);
  if (fit.score < 0.5) throw new Error(`The real ${type} doesn't line up with the new picture (only ${Math.round(fit.score * 100)}% alike)`);
  if (Math.abs(fit.turn) < 0.02) fit.turn = 0;
  if (fit.scale < 0.2 || fit.scale > 2.5) throw new Error(`The new picture shows the ${type} at another size (${fit.scale.toFixed(2)})`);
  const size = Math.max(drawnBox.y1 - drawnBox.y0, drawnBox.x1 - drawnBox.x0) + 1;
  if (type === "earring") {
    // It hangs from the ear: where the two shapes differ a little, the top must still be exactly at the piercing.
    const [a, b] = [topOf(realMask, realBox), topOf(drawn, drawnBox)];
    const at = moved(fit, a.x, a.y);
    if (Math.hypot(b.x - at.x, b.y - at.y) < size * 0.1) { fit.tx += b.x - at.x; fit.ty += b.y - at.y; }
  }
  const mask = await moveBy(realMask, 1, fit);
  // The AI's version is taken out completely, so the two only have to hang in the same place at about the same size.
  const near = grow(mask, OUT_W, OUT_H, Math.max(6, Math.round(size * 0.07)));
  const close = grow(drawn, OUT_W, OUT_H, Math.max(6, Math.round(size * 0.07)));
  let over = 0, all = 0, under = 0, mine = 0;
  for (let i = 0; i < N; i++) {
    if (drawn[i] > 127) { all++; if (near[i] < 128) over++; }
    if (mask[i] > 127) { mine++; if (close[i] < 128) under++; }
  }
  if (over > all * 0.15 || under > mine * 0.3) throw new Error(`The real ${type} doesn't line up with the new picture (${Math.round(Math.max(over / all, under / mine) * 100)}% sticks out)`);

  // The real piece without the skin that came along at its edge, moved to its place.
  const { alpha, color } = matte(photoRaw, threads(photoRaw, realMask, OUT_W, OUT_H), OUT_W, OUT_H, type !== "earring", blown);
  const hung = type === "necklace" ? await hang(photoRaw, color, alpha, realMask, drawn, fit, size, place) : null;
  // A plain chain or a collar can't be hung lower: it has to be the same loop on the same place of the body already.
  if (!hung && place && (Math.abs(place.low * OUT_H - (drawnBox.y1 + 1)) > OUT_H * 0.05 || Math.abs(fit.scale / place.scale - 1) > 0.25)) throw new Error("The new picture shows the necklace at another length");
  const keep = hung?.keep ?? (await moveBy(Buffer.from(alpha), 1, fit));
  const real = hung?.real ?? (await moveBy(Buffer.from(color), 3, fit, grow(keep.map((v) => (v ? 255 : 0)), OUT_W, OUT_H, 3)));
  if (type === "necklace" && !hung) for (const left of [true, false]) {
    // Without a pendant: what the new hair or neck hides of the AI's necklace, it hides of the real one too.
    const half = (i: number) => (i % OUT_W < (drawnBox.x0 + drawnBox.x1) / 2) === left;
    let top = OUT_H;
    for (let i = 0; i < N; i++) if (drawn[i] > 127 && half(i)) { top = (i / OUT_W) | 0; break; }
    for (let i = 0; i < top * OUT_W; i++) if (keep[i] && half(i)) keep[i] = 0;
  }
  const round = type === "ring" || type === "bracelet";
  if (type === "earring") tuckBehindEar(real, keep, mask, drawn, size);
  if (round) await seatEnds(real, keep, mask, drawn, scene, body, size);
  inThisLight(real, keep, scene, drawn);

  // The AI's version goes away: hair continues as hair and skin as skin.
  const gone = grow(threads(scene, drawn, OUT_W, OUT_H), OUT_W, OUT_H, round || hung ? 9 : 4);
  if (round) {
    // Where the band disappears behind the finger or the wrist, the mark often ends a little too early.
    const k = Math.max(4, Math.round(size * 0.05)), body = grow(grow(drawn, OUT_W, OUT_H, -k), OUT_W, OUT_H, k + 2);
    const count = (m: Uint8Array) => m.reduce((t, v) => t + (v > 127 ? 1 : 0), 0);
    const ends = new Uint8Array(N);
    if (count(body) > count(drawn) * 0.6) { for (let i = 0; i < N; i++) if (drawn[i] > 127 && body[i] < 128) ends[i] = 255; }
    // A thin vine has no broad middle: its ends are the two points furthest apart.
    else for (const p of parts(drawn, OUT_W, OUT_H)) {
      const far = (x: number, y: number) => p.px.reduce((m, i) => { const d = Math.hypot((i % OUT_W) - x, ((i / OUT_W) | 0) - y); return d > m.d ? { d, i } : m; }, { d: -1, i: p.px[0] }).i;
      const a = far(p.px[0] % OUT_W, (p.px[0] / OUT_W) | 0), z = far(a % OUT_W, (a / OUT_W) | 0);
      ends[a] = ends[z] = 255;
    }
    const open = grow(ends, OUT_W, OUT_H, k);
    for (let i = 0; i < N; i++) if (open[i]) gone[i] = 255;
  }
  const out = Buffer.from(patchFill(scene, gone, OUT_W, OUT_H));
  if (hung) clothFill(out, scene, grow(hung.old, OUT_W, OUT_H, Math.max(8, Math.round(size * 0.02))), OUT_W, OUT_H); // the pendant now hangs somewhere else
  if (round || hung) {
    const open = grow(gone, OUT_W, OUT_H, 2).map((v, i) => (keep[i] > 250 ? 0 : v));
    for (const r of [15, 15, 9]) evenBorders(out, open, OUT_W, OUT_H, r);
  }

  seen.keep = keep;
  // A soft shadow where the piece touches, then the piece itself.
  const shade = await gray(keep).blur(Math.max(3, size * 0.018)).extractChannel(0).raw().toBuffer();
  const drop = Math.round(size * 0.012) + 1;
  for (let i = 0; i < N; i++) {
    const s = i >= drop * OUT_W ? shade[i - drop * OUT_W] / 255 : 0, k = keep[i] / 255;
    if (s || k) for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.round(real[i * 3 + c] * k + out[i * 3 + c] * (1 - 0.45 * s) * (1 - k));
  }
  return out;
}

/** Asks about a picture; null when no reader gives a usable answer in time, so a picture never waits for it. */
async function ask<T = unknown>(pngs: Buffer[], question: string, usable: (a: unknown) => boolean = (a) => Boolean(a && typeof a === "object")): Promise<T | null> {
  return (await askBoth([...pngs.map((b) => dataUrlToPart(dataUrl(b, "image/png"))), { text: question }], (a) => (usable(a) ? (a as T) : null)).catch(() => null))?.value ?? null;
}

/** The pose and the crop in words. Without them the AI follows the scene's text instead, turns the arm and steps back. */
const FRAMING_QUESTION = `Describe only how this photo is framed, so that someone who can't see it could take the same one: which part of the body it shows, where that part comes into the picture and where it leaves it, in which direction it points (for example: the forearm runs from the top left to the bottom right), what the hand or the head does, which way the person faces, and where the picture cuts the body off. Say whether any face or head hair is in it. Nothing about colors, clothes, jewelry or the background. Reply JSON {"framing": "<at most 60 words>"}.`;

/** What a camera move needs to know about the finished picture. Without a mark of the person, everything moves as one. */
async function forCamera(keep: Buffer, marks: (Buffer | null)[]): Promise<Pick<CloseUpInfo, "front" | "at">> {
  const box = bbox(Buffer.from(keep.map((v) => (v > 127 ? 255 : 0))), OUT_W, OUT_H, 0.0001);
  const at = box ? { x: (box.x0 + box.x1) / 2 / OUT_W, y: (box.y0 + box.y1) / 2 / OUT_H } : undefined;
  const there = marks.filter((m): m is Buffer => Boolean(m));
  if (!there.length) return { at };
  // The piece belongs to her: where it stands out beside the wrist or the neck, it must move with her and never bend.
  const all = grow(keep, OUT_W, OUT_H, 3);
  for (const m of there) for (let i = 0; i < N; i++) if (m[i] > 127) all[i] = 255;
  const png = await sharp(Buffer.from(all), { raw: { width: OUT_W, height: OUT_H, channels: 1 } }).resize(OUT_W / 4, OUT_H / 4, { fit: "fill" }).png().toBuffer();
  return { at, front: dataUrl(png, "image/png") };
}

/** `front`: a small mark (PNG) of the person and the jewelry, so a camera move knows what is near. `at`: the middle of the piece, in parts of the picture. */
export type CloseUpInfo = { tell: string[]; front?: string; at?: { x: number; y: number } };

/**
 * Makes a 9:16 close-up from a worn product photo, keeping the piece exact.
 * `scene` describes everything that may change (model look, hair, clothes, place, light).
 * `description` is the brand's own text about the piece: a necklace length it gives wins over what the AI reads.
 * `info` collects what the user has to check when the app couldn't, and what the camera needs to film the picture.
 */
export async function closeUpFromWornPhoto(photo: { mime_type: string; data: string }, scene: string, type: JewelryType = "earring", description = "", info: CloseUpInfo = { tell: [] }): Promise<string> {
  const src = await sharp(Buffer.from(photo.data, "base64")).rotate().removeAlpha().png().toBuffer();
  const { width: W = 0, height: H = 0 } = await sharp(src).metadata();
  if (!W || !H) throw new Error("Couldn't read the product photo");

  // 1. The real piece, and a 9:16 window around it that makes it large.
  const real = await mark(src, type, W, H);
  if (!real) throw new Error(`Couldn't find the ${type} in the photo`);
  const b = real.box, pw = b.x1 - b.x0 + 1, ph = b.y1 - b.y0 + 1;
  if (pw * ph > W * H * 0.7) throw new Error(`Couldn't tell the ${type} apart from the rest of the photo`);
  const region = frameAround(W, H, aroundOf(type, b, H), b, Math.max(H * 0.45, ph * 3.2, pw * 3.2));
  const crop = await cut(sharp(src), W, H, region, "copy");
  const realMask = await binary(await cut(sharp(real.px, { raw: { width: W, height: H, channels: 1 } }), W, H, region, "background"));
  const stretched = region.top < 0 || region.left < 0;

  // 2. A new model and place around it.
  // A choker, a collarbone chain and a long pendant are different products. How low it hangs in the photo is measured.
  const low = (b.y1 + 1 - region.top) / region.height, wide = pw / region.width;
  const [framing, read] = await Promise.all([
    ask<{ framing?: string }>([crop], FRAMING_QUESTION),
    type === "necklace" ? ask([crop], LENGTH_QUESTION, readable) : null,
  ]);
  const ends = type === "necklace" ? lengthFrom(description) || lengthLine(lengthInWords(read)).replace(/^Length: /, "") : "";
  const length = type === "necklace" ? `LENGTH OF THE NECKLACE, which is part of the product: its lowest point is ${Math.round(low * 100)}% of the way down the photo, and it must be exactly as far down in the new picture. ${ends ? `On the body, ${ends} ` : ""}The chain is never shorter or longer, and its two sides leave at the same places.` : "";
  const shown = typeof framing?.framing === "string" ? framing.framing.replace(/\s+/g, " ").trim().slice(0, 500) : "";
  const middle = (at: number, size: number) => Math.round((at / size) * 100);
  const where = `The middle of the ${type} is ${middle((b.x0 + b.x1) / 2 - region.left, region.width)}% from the left and ${middle((b.y0 + b.y1) / 2 - region.top, region.height)}% from the top, and it is ${Math.round(wide * 100)}% as wide as the picture: the same in the new picture.`;
  const { view, part, fixed } = WEARS[type];
  const painted = await generateImage(
    [
      { text: "THE PHOTO TO EDIT:" },
      dataUrlToPart(dataUrl(crop, "image/png")),
      { text: `Edit this real product photo of ${view}. It works like a retouch: lay the new picture over the old one and ${fixed} still match.
KEEP exactly where they are, at the same size: the ${type}, the ${part} wearing it, the pose, which way the person faces (never mirror the photo), the camera angle, the crop and the distance. Don't zoom, move, turn or reframe anything, even if the description below sounds different. What is outside the photo stays outside: when it shows no face, the new picture shows no face. Keep the soft light on the ${type} and the skin next to it as it is now.
CHANGE the looks only: the person gets the hair, skin tone and clothes of the model described below, and the background becomes the place described below, softly out of focus. New hair must not cover the ${type}. None of the old hair, clothes or background stays.${stretched ? " The stretched bands at the edges are empty space: continue the picture there." : ""}
FRAMING OF THE PHOTO, which stays:${shown ? ` ${shown}` : ""} ${where} The description below may sound like another pose or a wider picture. Then this framing wins, and only the looks, the clothes, the place and the light come from the description. What this framing doesn't show (a face, hair, the rest of the body) stays out of the picture.${length ? `\n${length}` : ""}
${scene.slice(0, 1600)}
One ${type} only, no other jewelry. A real, photorealistic photo with natural skin texture. No text, no logos.` },
    ],
    "9:16",
    "2K", // same price as 1K, and sharp enough to crop
  );
  const paintedPng = await sharp(await download(painted)).removeAlpha().png().toBuffer();

  // 3. Where the AI put its own version. The picture is cropped around it when it zoomed out, so this stays a close-up.
  const { width: PW = 0, height: PH = 0 } = await sharp(paintedPng).metadata();
  // For a ring or a bracelet also the hand and arm, so an open cuff ends on the wrist and not beside it.
  const [found, arm, person] = await Promise.all([
    mark(paintedPng, type, PW, PH),
    type === "bracelet" || type === "ring" ? mark(paintedPng, "arm", PW, PH).catch(() => null) : null,
    mark(paintedPng, "person", PW, PH).catch(() => null),
  ]);
  if (!found) throw new Error(`The new picture has no ${type} to replace`);
  const d = found.box, dh = d.y1 - d.y0 + 1, dw = d.x1 - d.x0 + 1;
  const show = frameAround(PW, PH, aroundOf(type, d, PH), d, Math.max(PH * 0.4, dh * 3.4, dw * 3));
  const scenePng = await cut(sharp(paintedPng), PW, PH, show, "copy");
  const drawn = await binary(await cut(sharp(found.px, { raw: { width: PW, height: PH, channels: 1 } }), PW, PH, show, "background"));

  // 4. The real piece goes exactly over it. A necklace first gets its own length back: where it ends is known from its mark, and the reader finds the same place on both bodies.
  const place = type === "necklace" && read ? onThisBody(Object.assign({}, Array.isArray(read) ? read[0] : read, { lowest: Math.round(low * 1000) }), await ask([scenePng], LENGTH_QUESTION, readable)) : null;
  if (type === "necklace" && !place) info.tell.push("the app couldn't measure how long the necklace is on the new model. Compare where it ends with your photo, or press Redo.");
  const body = arm && (await binary(await cut(sharp(arm.px, { raw: { width: PW, height: PH, channels: 1 } }), PW, PH, show, "background")));
  const seen: { keep?: Buffer } = {};
  const out = await layOver(crop, realMask, scenePng, drawn, type, OUT_W / region.width, place, body, seen);
  const near = person && (await binary(await cut(sharp(person.px, { raw: { width: PW, height: PH, channels: 1 } }), PW, PH, show, "background")));
  if (seen.keep) Object.assign(info, await forCamera(seen.keep, [near, body]));
  return dataUrl(await sharp(out, { raw: { width: OUT_W, height: OUT_H, channels: 3 } }).jpeg({ quality: 93 }).toBuffer(), "image/jpeg");
}
