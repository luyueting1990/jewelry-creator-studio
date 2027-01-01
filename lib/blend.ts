/**
 * Putting a real piece of jewelry into another picture without it looking pasted.
 * All pictures are raw: RGB (3 bytes a pixel) or masks (1 byte, 0–255), w × h.
 */

/** Grows (n > 0) or shrinks (n < 0) a mask by n pixels. */
export function grow(mask: Uint8Array, w: number, h: number, n: number): Uint8Array {
  const r = Math.abs(n), on = n > 0;
  const pass = (src: Uint8Array, step: number, count: number, lines: number, next: number) => {
    const out = new Uint8Array(src.length);
    for (let l = 0; l < lines; l++) {
      const at = l * next;
      let last = -1e9; // the last pixel seen that spreads
      for (let i = 0; i < count; i++) { if (src[at + i * step] > 127 === on) last = i; if (i - last <= r) out[at + i * step] = 1; }
      last = 1e9;
      for (let i = count - 1; i >= 0; i--) { if (src[at + i * step] > 127 === on) last = i; if (last - i <= r) out[at + i * step] = 1; }
    }
    for (let i = 0; i < out.length; i++) out[i] = (out[i] === 1) === on ? 255 : 0;
    return out;
  };
  return r ? pass(pass(mask, 1, w, h, w), w, h, w, 1) : Uint8Array.from(mask);
}

/** What the picture looks like without the masked part: colors flow in smoothly from its edge. */
export function smoothFill(px: Uint8Array, mask: Uint8Array, w: number, h: number): Float32Array {
  const out = Float32Array.from(px);
  const todo: number[] = [];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) if (mask[y * w + x] > 127) todo.push(y * w + x);
  // A first guess from the outside in, then averaging until it is smooth.
  const known = new Uint8Array(w * h);
  for (let i = 0; i < known.length; i++) known[i] = mask[i] > 127 ? 0 : 1;
  for (let rest = todo; rest.length; ) {
    const now = rest.filter((i) => known[i - 1] || known[i + 1] || known[i - w] || known[i + w]);
    if (!now.length) break;
    for (const i of now) {
      for (let c = 0; c < 3; c++) {
        let s = 0, n = 0;
        for (const o of [i - 1, i + 1, i - w, i + w]) if (known[o]) { s += out[o * 3 + c]; n++; }
        out[i * 3 + c] = s / n;
      }
    }
    for (const i of now) known[i] = 1;
    rest = rest.filter((i) => !known[i]);
  }
  for (let k = 0; k < 120; k++)
    for (const i of todo) for (let c = 0; c < 3; c++) out[i * 3 + c] += 1.6 * ((out[(i - 1) * 3 + c] + out[(i + 1) * 3 + c] + out[(i - w) * 3 + c] + out[(i + w) * 3 + c]) / 4 - out[i * 3 + c]);
  return out;
}

/**
 * Removes the masked part from a picture by copying small patches of what is around it (hair stays hair, skin stays
 * skin), starting where lines run into the hole so they continue through it.
 */
export function patchFill(px: Uint8Array, mask: Uint8Array, w: number, h: number): Uint8Array {
  const out = Uint8Array.from(px);
  const R = 5, FAR = 60, STEP = 2;
  const hole = new Uint8Array(w * h);
  let left = 0;
  for (let i = 0; i < hole.length; i++) if (mask[i] > 127) { hole[i] = 1; left++; }
  const firstHole = Uint8Array.from(hole);
  // How many pixels of each patch position are holes, so sources can be checked quickly.
  const sum = new Int32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) sum[(y + 1) * (w + 1) + x + 1] = firstHole[y * w + x] + sum[y * (w + 1) + x + 1] + sum[(y + 1) * (w + 1) + x] - sum[y * (w + 1) + x];
  const holesIn = (x: number, y: number) => sum[(y + R + 1) * (w + 1) + x + R + 1] - sum[(y - R) * (w + 1) + x + R + 1] - sum[(y + R + 1) * (w + 1) + x - R] + sum[(y - R) * (w + 1) + x - R];
  const sure = new Float32Array(w * h);
  for (let i = 0; i < sure.length; i++) sure[i] = hole[i] ? 0 : 1;
  const gray = (i: number) => out[i * 3] * 0.3 + out[i * 3 + 1] * 0.59 + out[i * 3 + 2] * 0.11;
  const inside = (i: number) => { const x = i % w, y = (i / w) | 0; return x > R && y > R && x < w - R - 1 && y < h - R - 1; };
  const onEdge = (i: number) => hole[i] && inside(i) && (!hole[i - 1] || !hole[i + 1] || !hole[i - w] || !hole[i + w]);
  const rank = (i: number) => {
    let c = 0, gx = 0, gy = 0, best = 0;
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) c += sure[i + y * w + x];
    for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) {
      const j = i + y * w + x;
      if (hole[j] || hole[j + 1] || hole[j - 1] || hole[j + w] || hole[j - w]) continue;
      const a = gray(j + 1) - gray(j - 1), b = gray(j + w) - gray(j - w);
      if (a * a + b * b > best) { best = a * a + b * b; gx = a; gy = b; }
    }
    const nx = hole[i + 1] - hole[i - 1], ny = hole[i + w] - hole[i - w], n = Math.hypot(nx, ny) || 1;
    return (c / (2 * R + 1) ** 2) * (Math.abs(-gy * nx + gx * ny) / n / 255 + 0.02);
  };
  const source = new Int32Array(w * h).map((_, i) => i);
  const line = new Map<number, number>();
  for (let i = 0; i < hole.length; i++) if (onEdge(i)) line.set(i, rank(i));
  while (left > 0 && line.size) {
    let at = -1, top = -1;
    for (const [i, v] of line) if (v > top) { top = v; at = i; }
    const X = at % w, Y = (at / w) | 0;
    const spots: number[] = [];
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) if (!hole[at + y * w + x]) spots.push(y * w + x);
    let from = -1, low = Infinity;
    for (let far = FAR; from < 0 && far <= FAR * 8; far *= 2)
      for (let y = Math.max(R + 1, Y - far); y < Math.min(h - R - 1, Y + far); y += STEP)
        for (let x = Math.max(R + 1, X - far); x < Math.min(w - R - 1, X + far); x += STEP) {
          if (holesIn(x, y)) continue;
          const s = y * w + x;
          let d = ((x - X) ** 2 + (y - Y) ** 2) * 0.05; // nearby first
          for (let k = 0; k < spots.length && d < low; k++) {
            const a = (at + spots[k]) * 3, b = (s + spots[k]) * 3;
            d += (out[a] - out[b]) ** 2 + (out[a + 1] - out[b + 1]) ** 2 + (out[a + 2] - out[b + 2]) ** 2;
          }
          if (d < low) { low = d; from = s; }
        }
    if (from < 0) break;
    const trust = rank(at) >= 0 ? spots.reduce((t, o) => t + sure[at + o], 0) / (2 * R + 1) ** 2 : 0;
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
      const i = at + y * w + x;
      if (!hole[i]) continue;
      for (let c = 0; c < 3; c++) out[i * 3 + c] = out[(from + y * w + x) * 3 + c];
      hole[i] = 0;
      source[i] = from + y * w + x;
      sure[i] = trust;
      left--;
    }
    for (let y = -R - 3; y <= R + 3; y++) for (let x = -R - 3; x <= R + 3; x++) {
      const i = at + y * w + x;
      if (i < 0 || i >= hole.length) continue;
      if (onEdge(i)) line.set(i, rank(i)); else line.delete(i);
    }
  }
  // Every pixel also listens to the patches next to it, so they melt together instead of meeting in blocks.
  const V = 4;
  for (let i = 0; i < w * h; i++) {
    if (!firstHole[i] || !inside(i)) continue;
    const sumC = [0, 0, 0];
    let t = 0;
    for (let y = -V; y <= V; y++) for (let x = -V; x <= V; x++) {
      const j = i + y * w + x, from = source[j] - (y * w + x);
      if (!firstHole[j] || source[j] === j || from < 0 || from >= w * h || firstHole[from]) continue;
      const k = Math.exp(-(x * x + y * y) / 9);
      for (let c = 0; c < 3; c++) sumC[c] += px[from * 3 + c] * k;
      t += k;
    }
    if (t) for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.round(sumC[c] / t);
  }
  // Patches bring the texture; where their color is close to what is around the hole, it takes that exact color, so no seam shows.
  const even = smoothFill(px, mask, w, h);
  const blur = (v: Float32Array) => {
    const r = 6, pass = (src: Float32Array, step: number, other: number, n: number, m: number) => {
      const o = new Float32Array(src.length);
      for (let a = 0; a < m; a++) for (let b = 0; b < n; b++) {
        let t = 0, k = 0;
        for (let d = -r; d <= r; d++) if (b + d >= 0 && b + d < n) { t += src[a * other + (b + d) * step]; k++; }
        o[a * other + b * step] = t / k;
      }
      return o;
    };
    return pass(pass(v, 1, w, w, h), w, 1, h, w);
  };
  const low = [0, 1, 2].map((c) => blur(Float32Array.from({ length: w * h }, (_, i) => out[i * 3 + c])));
  for (let i = 0; i < w * h; i++) {
    if (!firstHole[i]) continue;
    const off = Math.max(...[0, 1, 2].map((c) => Math.abs(even[i * 3 + c] - low[c][i])));
    const k = Math.max(0, Math.min(1, (34 - off) / 16));
    for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.max(0, Math.min(255, Math.round(out[i * 3 + c] + k * (even[i * 3 + c] - low[c][i]))));
  }
  return out;
}

/** Largest value within r pixels (a square). */
function most(v: Float32Array, w: number, h: number, r: number): Float32Array {
  const pass = (src: Float32Array, across: boolean) => {
    const out = new Float32Array(src.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let m = 0;
      for (let k = -r; k <= r; k++) {
        const X = across ? x + k : x, Y = across ? y : y + k;
        if (X >= 0 && Y >= 0 && X < w && Y < h) m = Math.max(m, src[Y * w + X]);
      }
      out[y * w + x] = m;
    }
    return out;
  };
  return pass(pass(v, true), false);
}

/** How much each pixel stands out as part of a thin bright line. */
function ridges(px: Uint8Array, w: number, h: number): { gray: Float32Array; ridge: Float32Array } {
  const gray = new Float32Array(w * h);
  for (let i = 0; i < gray.length; i++) gray[i] = px[i * 3] * 0.3 + px[i * 3 + 1] * 0.59 + px[i * 3 + 2] * 0.11;
  const darkest = most(gray.map((v) => 255 - v), w, h, 3).map((v) => 255 - v);
  const base = most(darkest, w, h, 3);
  return { gray, ridge: gray.map((v, i) => v - base[i]) };
}

/**
 * How different each pixel is from everything right around the piece. Skin is there, but often hair too, and a cut-out
 * takes bits of both along: a dark hair between two beads looks nothing like skin, and still isn't jewelry.
 */
function unlikeAround(px: Uint8Array, wide: Uint8Array, not: Uint8Array, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h), R = 26;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (wide[i] < 128) continue;
    const low = [999, 999, 999, 999]; // the closest few, so one odd pixel doesn't decide
    for (let Y = Math.max(0, y - R); Y <= Math.min(h - 1, y + R); Y += 3) for (let X = Math.max(0, x - R); X <= Math.min(w - 1, x + R); X += 3) {
      const j = Y * w + X;
      if (not[j] > 127) continue;
      const d = Math.max(Math.abs(px[i * 3] - px[j * 3]), Math.abs(px[i * 3 + 1] - px[j * 3 + 1]), Math.abs(px[i * 3 + 2] - px[j * 3 + 2]));
      if (d < low[3]) { low[3] = d; low.sort((a, b) => a - b); }
    }
    out[i] = low[3] === 999 ? 255 : low[3];
  }
  return out;
}

/**
 * The piece without the skin behind it: its own color, and how much of each pixel it covers. A cut-out always takes a
 * little skin along, and edges and clear threads are a mix of both; here the skin is taken out of that mix.
 * `solid`: a ring, bracelet or necklace. Its mark fits closely, polished metal mirrors the skin, and its thin parts are
 * chain, so nothing in it is a gap, also where gold looks just like the skin. Only the shadow beside a chain is left out.
 */
export function matte(px: Uint8Array, mask: Uint8Array, w: number, h: number, solid = false): { alpha: Uint8Array; color: Uint8Array } {
  const wide = grow(mask, w, h, 1);
  const behind = smoothFill(px, grow(mask, w, h, 3), w, h);
  const deep = grow(mask, w, h, solid ? -3 : -8);
  const diff = unlikeAround(px, wide, grow(mask, w, h, 3), w, h);
  const { gray, ridge } = ridges(px, w, h);
  for (let i = 0; i < w * h; i++) if (wide[i] > 127 && ridge[i] > 6 && diff[i] > 3) { // exactly the color of the backdrop: a gap, not a thread
    const skin = behind[i * 3] * 0.3 + behind[i * 3 + 1] * 0.59 + behind[i * 3 + 2] * 0.11;
    if (gray[i] > skin + 5) diff[i] = Math.max(diff[i], 24); // skin between two dark hairs is a thin line too, but never brighter than skin
  }
  const line = new Uint8Array(w * h);
  if (solid) {
    const thick = grow(grow(mask, w, h, -7), w, h, 9), bright = most(gray.map((v, i) => (mask[i] > 127 ? v : 0)), w, h, 3);
    for (let i = 0; i < w * h; i++) {
      if (wide[i] < 128 || thick[i] > 127) continue;
      const skin = behind[i * 3] * 0.3 + behind[i * 3 + 1] * 0.59 + behind[i * 3 + 2] * 0.11;
      if (gray[i] < skin - 6 && bright[i] > gray[i] + 9) { diff[i] = 0; deep[i] = 0; } // its shadow, next to the chain itself
      else if (mask[i] > 127) line[i] = 255;
    }
  }
  const peak = most(diff, w, h, 3);
  const color = Uint8Array.from(px), alpha = new Uint8Array(w * h);
  // Sure pixels keep their own color; the others take the color of the nearest sure one.
  const has = new Uint8Array(w * h);
  let edge: number[] = [];
  for (let i = 0; i < w * h; i++) if (deep[i] > 127 || (wide[i] > 127 && diff[i] > 16 && diff[i] > 0.72 * peak[i])) { has[i] = 1; alpha[i] = 255; edge.push(i); }
  while (edge.length) {
    const next: number[] = [];
    for (const i of edge) for (const o of [i - 1, i + 1, i - w, i + w]) {
      if (o < 0 || o >= has.length || has[o] || wide[o] < 128) continue;
      has[o] = 1;
      let own = 0, size = 0;
      for (let c = 0; c < 3; c++) {
        const f = color[i * 3 + c], b = behind[o * 3 + c];
        own += (px[o * 3 + c] - b) * (f - b);
        size += (f - b) ** 2;
      }
      const t = (size < 60 ? 0 : Math.max(0, Math.min(1, own / size))) * Math.min(1, diff[o] / 9);
      alpha[o] = Math.round(255 * (t < 0.12 ? 0 : t));
      for (let c = 0; c < 3; c++) color[o * 3 + c] = t > 0.9 ? px[o * 3 + c] : color[i * 3 + c];
      next.push(o);
    }
    edge = next;
  }
  // Skin-colored spots inside a metal wire belong to the wire.
  const closed = grow(grow(alpha, w, h, 2), w, h, -2);
  for (let i = 0; i < alpha.length; i++) if (closed[i] > 127 && mask[i] > 127 && alpha[i] < 255 && diff[i] > 9) { alpha[i] = 255; for (let c = 0; c < 3; c++) color[i * 3 + c] = px[i * 3 + c]; }
  if (solid) {
    // Where the chain was seen clearly it stays as found; elsewhere the middle of the mark is the chain.
    const core = grow(line, w, h, -1), seen = grow(Uint8Array.from(alpha, (v, i) => (v > 140 && line[i] ? 255 : 0)), w, h, 2);
    for (let i = 0; i < alpha.length; i++) if (line[i] && !seen[i]) {
      const a = core[i] > 127 ? 255 : 110;
      if (a > alpha[i]) { alpha[i] = a; for (let c = 0; c < 3; c++) color[i * 3 + c] = px[i * 3 + c]; }
    }
    // And no seam where the two meet.
    const joined = grow(grow(alpha, w, h, 3), w, h, -3);
    for (let i = 0; i < alpha.length; i++) if (core[i] > 127 && joined[i] > 127 && alpha[i] < 200) { alpha[i] = 255; for (let c = 0; c < 3; c++) color[i * 3 + c] = px[i * 3 + c]; }
  }
  // Single pixels that only look different by chance: at an edge they make it look rough.
  const before = Uint8Array.from(alpha);
  for (let i = w + 1; i < alpha.length - w - 1; i++) {
    if (!before[i]) continue;
    let n = 0;
    for (const o of [-1, 1, -w, w, -w - 1, -w + 1, w - 1, w + 1]) if (before[i + o] > 60) n++;
    if (n < 3) alpha[i] = 0;
  }
  return { alpha, color };
}

/** The separate parts of a mask, biggest first. */
export function parts(mask: Uint8Array, w: number, h: number): { px: number[]; top: number }[] {
  const seen = new Uint8Array(w * h), out: { px: number[]; top: number }[] = [];
  for (let i = 0; i < mask.length; i++) {
    if (seen[i] || mask[i] < 128) continue;
    const px = [i];
    seen[i] = 1;
    for (let k = 0; k < px.length; k++) {
      const x = px[k] % w;
      for (const o of [px[k] - w, px[k] + w, x ? px[k] - 1 : -1, x < w - 1 ? px[k] + 1 : -1]) if (o >= 0 && o < mask.length && !seen[o] && mask[o] > 127) { seen[o] = 1; px.push(o); }
    }
    out.push({ px, top: (px[0] / w) | 0 });
  }
  return out.sort((a, b) => b.px.length - a.px.length);
}

/** Thin bright threads between the marked parts (a clear string between two beads) that the mask missed. */
export function threads(px: Uint8Array, mask: Uint8Array, w: number, h: number): Uint8Array {
  const { ridge } = ridges(px, w, h);
  const close = grow(mask, w, h, 40), thin = new Uint8Array(w * h);
  for (let i = 0; i < thin.length; i++) if (close[i] > 127 && mask[i] < 128 && ridge[i] > 9) thin[i] = 255;
  const joined = grow(thin, w, h, 1), touch = grow(mask, w, h, 4), out = Uint8Array.from(mask);
  const owner = new Int32Array(w * h).fill(-1);
  parts(touch, w, h).forEach((p, k) => p.px.forEach((i) => (owner[i] = k)));
  for (const p of parts(joined, w, h)) {
    let x0 = w, x1 = 0, y0 = h, y1 = 0;
    const meets = new Map<number, [number, number]>();
    for (const i of p.px) {
      const x = i % w, y = (i / w) | 0;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      if (owner[i] >= 0) meets.set(owner[i], [x, y]);
    }
    const long = Math.hypot(x1 - x0, y1 - y0);
    if (long > 14 && p.px.length < long * 7 && meets.size > 1) for (const i of p.px) if (thin[i]) out[i] = 255;
  }
  return out;
}
