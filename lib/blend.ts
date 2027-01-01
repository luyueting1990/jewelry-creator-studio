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
    // In the dark the eye sees much smaller differences, and skin nearby would draw a pale ring on a black background.
    const most = Math.max(5, Math.min(34, (low[0][i] * 0.3 + low[1][i] * 0.59 + low[2][i] * 0.11) * 0.35));
    const k = Math.max(0, Math.min(1, (most - off) / (most * 0.47)));
    for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.max(0, Math.min(255, Math.round(out[i * 3 + c] + k * (even[i * 3 + c] - low[c][i]))));
  }
  return out;
}

/**
 * Moves the outline of a rough mark to the real edge in the picture (a guided filter): inside small windows the mark is
 * explained by the picture's own colors, so the outline follows where gold ends and a dress or skin begins. 0–1.
 */
function toEdge(px: Uint8Array, mask: Uint8Array, w: number, h: number, r: number): Float32Array {
  // Only the part of the picture with the piece in it.
  let x0 = w, x1 = -1, y0 = h, y1 = -1;
  for (let i = 0; i < mask.length; i++) if (mask[i] > 127) { const x = i % w, y = (i / w) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const out = new Float32Array(w * h);
  if (x1 < 0) return out;
  x0 = Math.max(0, x0 - 3 * r); y0 = Math.max(0, y0 - 3 * r); x1 = Math.min(w - 1, x1 + 3 * r); y1 = Math.min(h - 1, y1 + 3 * r);
  const W = x1 - x0 + 1, H = y1 - y0 + 1, n = W * H;
  const mean = (src: Float32Array) => {
    const pass = (v: Float32Array, step: number, other: number, len: number, lines: number) => {
      const o = new Float32Array(v.length);
      for (let l = 0; l < lines; l++) {
        let t = 0, k = 0;
        for (let i = -r; i < len; i++) {
          if (i + r < len) { t += v[l * other + (i + r) * step]; k++; }
          if (i - r - 1 >= 0) { t -= v[l * other + (i - r - 1) * step]; k--; }
          if (i >= 0) o[l * other + i * step] = t / k;
        }
      }
      return o;
    };
    return pass(pass(src, 1, W, W, H), W, 1, H, W);
  };
  const from = (f: (i: number) => number) => { const o = new Float32Array(n); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) o[y * W + x] = f((y + y0) * w + x + x0); return o; };
  const C = [0, 1, 2].map((c) => from((i) => px[i * 3 + c] / 255)), P = from((i) => (mask[i] > 127 ? 1 : 0));
  const times = (a: Float32Array, b: Float32Array) => a.map((v, i) => v * b[i]);
  const mC = C.map(mean), mP = mean(P), mCP = C.map((c) => mean(times(c, P)));
  const at = [[0, 1, 2], [1, 3, 4], [2, 4, 5]], vv = [[0, 0], [0, 1], [0, 2], [1, 1], [1, 2], [2, 2]].map(([a, b]) => mean(times(C[a], C[b])));
  const A = [0, 1, 2].map(() => new Float32Array(n)), B = new Float32Array(n), eps = 4e-4;
  for (let i = 0; i < n; i++) {
    const v = (a: number, b: number) => vv[at[a][b]][i] - mC[a][i] * mC[b][i] + (a === b ? eps : 0), p = (c: number) => mCP[c][i] - mC[c][i] * mP[i];
    const [a, b, c, d, e, f] = [v(0, 0), v(0, 1), v(0, 2), v(1, 1), v(1, 2), v(2, 2)];
    const m = [d * f - e * e, c * e - b * f, b * e - c * d, a * f - c * c, b * c - a * e, a * d - b * b], det = a * m[0] + b * m[1] + c * m[2];
    const q = [p(0), p(1), p(2)];
    A[0][i] = (m[0] * q[0] + m[1] * q[1] + m[2] * q[2]) / det;
    A[1][i] = (m[1] * q[0] + m[3] * q[1] + m[4] * q[2]) / det;
    A[2][i] = (m[2] * q[0] + m[4] * q[1] + m[5] * q[2]) / det;
    B[i] = mP[i] - A[0][i] * mC[0][i] - A[1][i] * mC[1][i] - A[2][i] * mC[2][i];
  }
  const mA = A.map(mean), mB = mean(B);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; out[(y + y0) * w + x + x0] = Math.max(0, Math.min(1, mA[0][i] * C[0][i] + mA[1][i] * C[1][i] + mA[2][i] * C[2][i] + mB[i])); }
  return out;
}

/**
 * What a large piece covered, when that is all cloth or all skin: the colors around it flow in evenly, with the fine grain
 * of the cloth next to it. Copied patches would show as stripes on satin. Leaves `out` as it is when much of what is
 * around it is something else, because then the patches are right.
 */
export function clothFill(out: Uint8Array, px: Uint8Array, hole: Uint8Array, w: number, h: number): void {
  const ring = grow(hole, w, h, 6), tones: number[] = [];
  const tone = (i: number) => px[i * 3] * 0.3 + px[i * 3 + 1] * 0.59 + px[i * 3 + 2] * 0.11 + (px[i * 3] - px[i * 3 + 2]) * 1.5;
  let x0 = w, x1 = 0, y0 = h, y1 = 0;
  for (let i = 0; i < hole.length; i++) {
    if (hole[i] > 127) { const x = i % w, y = (i / w) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    else if (ring[i] > 127) tones.push(tone(i));
  }
  if (!tones.length) return;
  tones.sort((a, b) => a - b);
  const cloth = tones[tones.length >> 1], other = (i: number) => Math.abs(tone(i) - cloth) > 45;
  if (tones.filter((t) => Math.abs(t - cloth) > 45).length > tones.length * 0.3) return;
  // What is not that cloth (a chain, a neckline close by) gives no color to it: there, the cloth goes on as it is nearest by.
  const around = grow(hole, w, h, 30), go = Uint8Array.from(px), known = new Uint8Array(w * h);
  let front: number[] = [];
  for (let i = 0; i < known.length; i++) if (around[i] > 127 && hole[i] < 128) known[i] = other(i) ? 0 : 1;
  const clean = grow(Uint8Array.from(known, (v) => (v ? 255 : 0)), w, h, -2); // not the blurry pixels where the two meet
  for (let i = 0; i < known.length; i++) { known[i] = clean[i] > 127 || (known[i] && ring[i] < 128 && around[i] < 128) ? 1 : 0; if (known[i]) front.push(i); }
  while (front.length) {
    const next: number[] = [];
    for (const i of front) { const x = i % w; for (const o of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (o >= 0 && o < known.length && !known[o] && around[o] > 127) { known[o] = 1; for (let c = 0; c < 3; c++) go[o * 3 + c] = go[i * 3 + c]; next.push(o); } }
    front = next;
  }
  const open = hole, even = smoothFill(go, hole, w, h);
  // The grain: how each pixel differs from its surroundings, from the place beside it with the least going on.
  const grain = (i: number, c: number) => { let t = 0; for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) t += px[(i + y * w + x) * 3 + c]; return px[i * 3 + c] - t / 49; };
  const W = x1 - x0 + 1, H = y1 - y0 + 1;
  let from = 0, calm = Infinity;
  for (const [dx, dy] of [[0, H + 8], [W + 8, 0], [-W - 8, 0], [0, -H - 8], [W + 8, H + 8], [-W - 8, H + 8]]) {
    if (x0 + dx < 4 || y0 + dy < 4 || x1 + dx > w - 5 || y1 + dy > h - 5) continue;
    let t = 0, n = 0;
    for (let y = y0; y <= y1; y += 4) for (let x = x0; x <= x1; x += 4) { const i = y * w + x; if (hole[i] > 127) { const j = i + dy * w + dx; t += open[j] > 127 ? 1e6 : Math.abs(grain(j, 1)) ** 2; n++; } }
    if (t / n < calm) { calm = t / n; from = dy * w + dx; }
  }
  for (let i = 0; i < hole.length; i++) if (hole[i] > 127) for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.max(0, Math.min(255, Math.round(even[i * 3 + c] + (from && calm < 60 ? grain(i + from, c) : 0))));
}

/**
 * Where two things meet in a filled part (a wrist and the street behind it), copied patches leave a torn border. Each
 * pixel near such a border takes the middle color of its surroundings, which turns it back into one line.
 */
export function evenBorders(px: Uint8Array, filled: Uint8Array, w: number, h: number, r = 9): void {
  const from = Uint8Array.from(px);
  // Brightness and warmth: skin and a gray street can be equally bright.
  const tone = new Float32Array(w * h);
  for (let i = 0; i < tone.length; i++) tone[i] = from[i * 3] * 0.3 + from[i * 3 + 1] * 0.59 + from[i * 3 + 2] * 0.11 + (from[i * 3] - from[i * 3 + 2]) * 1.5;
  const high = most(tone, w, h, r), low = most(tone.map((v) => -v), w, h, r);
  const disc: number[] = [];
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r) disc.push(y * w + x);
  const n = disc.length, near = new Float32Array(n);
  for (let y = r; y < h - r; y++) for (let x = r; x < w - r; x++) {
    const i = y * w + x;
    if (filled[i] < 128 || high[i] + low[i] < 45) continue; // no border close by
    for (let m = 0; m < n; m++) near[m] = tone[i + disc[m]];
    near.sort();
    const k = Math.max(0, Math.min(1, (near[(n * 0.97) | 0] - near[(n * 0.03) | 0] - 45) / 30));
    // A pixel that already is on the right side keeps its own grain.
    const wrong = k * Math.max(0, Math.min(1, (Math.abs(tone[i] - near[n >> 1]) - 8) / 14));
    if (!wrong) continue;
    const a = near[(n * 0.45) | 0], b = near[Math.min(n - 1, Math.ceil(n * 0.55) - 1)], t = [0, 0, 0];
    let c = 0;
    for (const o of disc) if (tone[i + o] >= a && tone[i + o] <= b) { c++; for (let q = 0; q < 3; q++) t[q] += from[(i + o) * 3 + q]; }
    for (let q = 0; q < 3; q++) px[i * 3 + q] = Math.round(from[i * 3 + q] * (1 - wrong) + (t[q] / c) * wrong);
  }
}

/** A mask as 0–1, blurred. */
function softly(mask: Uint8Array, w: number, h: number, sigma: number): Float32Array {
  const r = Math.ceil(sigma * 2.5), k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma))), all = k.reduce((a, b) => a + b);
  const pass = (src: Float32Array, step: number, other: number, n: number, m: number) => {
    const out = new Float32Array(src.length);
    for (let a = 0; a < m; a++) for (let b = 0; b < n; b++) {
      let t = 0;
      for (let d = -r; d <= r; d++) t += k[d + r] * src[a * other + Math.max(0, Math.min(n - 1, b + d)) * step];
      out[a * other + b * step] = t / all;
    }
    return out;
  };
  return pass(pass(Float32Array.from(mask, (v) => v / 255), 1, w, w, h), w, 1, h, w);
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
 * `blown`: how many times the photo was enlarged. Its edge pixels, half piece and half backdrop, got wider by that much.
 */
export function matte(px: Uint8Array, mask: Uint8Array, w: number, h: number, solid = false, blown = 1): { alpha: Uint8Array; color: Uint8Array } {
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
      const vivid = (v: ArrayLike<number>) => (Math.max(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]) - Math.min(v[i * 3], v[i * 3 + 1], v[i * 3 + 2])) / (Math.max(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]) + 1);
      const metal = vivid(px) < vivid(behind) * 0.6; // a shadow on skin is as red as the skin; dark silver is gray
      if (gray[i] < skin - 6 && bright[i] > gray[i] + 9 && !metal) { diff[i] = 0; deep[i] = 0; } // its shadow, next to the chain itself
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
  if (solid) {
    // The broad part of a piece gets the outline the photo shows, in the color from just inside it: a mark always takes a
    // thin rim of the old picture along (the black of a dress around a gold cuff). In an enlarged photo that rim is wider.
    const big = blown > 1.25, r = Math.max(3, Math.round(4 * blown)), rim = Math.max(1, Math.round(1.5 * blown)), B = big ? 9 : 5;
    const broad = grow(grow(mask, w, h, -B), w, h, B), apart = new Uint8Array(w * h);
    for (let i = 0; i < broad.length; i++) if (mask[i] > 127 && broad[i] < 128) apart[i] = 255;
    // What sticks out further than a tooth in the mark is a part of its own: a chain, a band, a stem. That stays as found.
    const beside = grow(broad, w, h, big ? 14 : 40), own = new Uint8Array(w * h);
    for (const p of parts(apart, w, h)) if (p.px.some((i) => beside[i] < 128)) for (const i of p.px) own[i] = 255;
    const keep = grow(own, w, h, 2), core = Uint8Array.from(mask, (v, i) => (own[i] ? 0 : v));
    const soft = toEdge(px, core, w, h, r), sure = grow(core, w, h, -r), may = grow(core, w, h, rim), well = grow(core, w, h, big ? -rim - 3 : -2);
    const home = Int32Array.from(well, (v, i) => (v > 127 ? i : -1));
    let front: number[] = [];
    for (let i = 0; i < home.length; i++) if (home[i] >= 0) front.push(i);
    while (front.length) {
      const next: number[] = [];
      for (const i of front) { const x = i % w; for (const o of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (o >= 0 && o < home.length && home[o] < 0 && may[o] > 127) { home[o] = home[i]; next.push(o); } }
      front = next;
    }
    for (let i = 0; i < core.length; i++) {
      if (keep[i] > 127 || (may[i] < 128 && !alpha[i])) continue;
      const t = sure[i] > 127 ? 1 : home[i] < 0 ? 0 : Math.max(0, Math.min(1, (soft[i] - 0.5) / 0.35));
      alpha[i] = Math.round(255 * t);
      if (home[i] >= 0 && well[i] < 128) for (let c = 0; c < 3; c++) color[i * 3 + c] = px[home[i] * 3 + c];
    }
  }
  if (solid) {
    // And no teeth in the outline of the broad parts: an edge is a line, not a saw.
    const broad = grow(grow(mask, w, h, -6), w, h, 8), soft = softly(alpha, w, h, 1.5 * Math.max(1, blown));
    for (let i = 0; i < alpha.length; i++) if (broad[i] > 127) alpha[i] = Math.round(255 * Math.max(0, Math.min(1, (soft[i] - 0.3) / 0.4)));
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
