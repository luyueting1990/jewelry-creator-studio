/**
 * Color vibe: the light and color of a second video (or photo) the user likes, measured and given to their own video.
 * Only the grade is copied (brightness, contrast, warmth, color strength), never the content. Runs in the browser, no AI cost.
 */

export type ColorVibe = {
  /** Lightness (0 to 1) at the points in STEPS, darkest to brightest. */
  tone: number[];
  /** The tint of near-grey areas in the shadows, middle and highlights: green–red and blue–yellow. */
  cast: [number, number][];
  /** How strong the colors are in general. */
  chroma: number;
  /** Five colors from dark to bright, to show the user what was read. */
  swatches: string[];
};

export const STRENGTHS = [
  { id: "soft", label: "Soft", amount: 0.4 },
  { id: "medium", label: "Medium", amount: 0.7 },
  { id: "strong", label: "Strong", amount: 1 },
] as const;
export type Strength = (typeof STRENGTHS)[number]["id"];

const STEPS = [0.02, 0.1, 0.25, 0.5, 0.75, 0.9, 0.98];
const BANDS = [0.25, 0.55, 0.85];
/** Limits, so a very different video can never ruin skin or jewelry. */
const MOST = { light: 0.14, cast: 0.045, less: 0.7, more: 1.35 };

const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));
const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

/** sRGB (0 to 1) → OKLab: lightness, green–red, blue–yellow. */
export function toLab(r: number, g: number, b: number): [number, number, number] {
  const [R, G, B] = [toLinear(r), toLinear(g), toLinear(b)];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

export function toRgb(L: number, a: number, b: number): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const out = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  return out.map((c) => clamp(toSrgb(Math.max(0, c)), 0, 1)) as [number, number, number];
}

/** Reads the vibe from the pixels (RGBA) of a few frames. */
export function measureColors(frames: ArrayLike<number>[]): ColorVibe {
  const px: [number, number, number, number, number, number][] = [];
  for (const d of frames) {
    for (let i = 0; i < d.length; i += 4) {
      const lab = toLab(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255);
      px.push([...lab, d[i], d[i + 1], d[i + 2]]);
    }
  }
  if (!px.length) throw new Error("There is no picture to read the colors from.");
  px.sort((p, q) => p[0] - q[0]);
  const at = (f: number) => px[Math.min(px.length - 1, Math.floor(f * px.length))];
  const cast = BANDS.map((mid): [number, number] => {
    let center: [number, number] = [0, 0];
    // Near-grey things (walls, clouds, white clothes) show the tint of the light; a red rose or a blue dress doesn't.
    // The search starts at pure grey and moves a few steps towards the tint that those things share.
    for (let step = 0; step < 5; step++) {
      let A = 0;
      let B = 0;
      let W = 0;
      for (const [L, a, b] of px) {
        const w = Math.exp(-(((L - mid) / 0.17) ** 2) - ((a - center[0]) ** 2 + (b - center[1]) ** 2) / 0.04 ** 2);
        A += a * w;
        B += b * w;
        W += w;
      }
      // With almost nothing grey in this band, the tint is unknown: stay close to neutral.
      const sure = W / (W + px.length * 0.01);
      center = [clamp((A / Math.max(W, 1e-9)) * sure, -0.06, 0.06), clamp((B / Math.max(W, 1e-9)) * sure, -0.06, 0.06)];
    }
    // What people feel is also the room itself (an orange restaurant, a blue pool), so the general mood counts too,
    // with strong colors held back so one bright object never decides it.
    let A = 0;
    let B = 0;
    let W = 0;
    for (const [L, a, b] of px) {
      const w = Math.exp(-(((L - mid) / 0.17) ** 2)) + 1e-4;
      const hold = Math.min(1, 0.08 / Math.max(1e-6, Math.hypot(a, b)));
      A += a * hold * w;
      B += b * hold * w;
      W += w;
    }
    return [center[0] * 0.6 + (A / W) * 0.4, center[1] * 0.6 + (B / W) * 0.4];
  });
  // Color strength is counted from the tint, so warm light alone doesn't read as "vivid" and turn skin orange.
  const tint = (L: number, k: 0 | 1) => along(L, BANDS, cast.map((c) => c[k]));
  const chroma = px.reduce((n, [L, a, b]) => n + Math.hypot(a - tint(L, 0), b - tint(L, 1)), 0) / px.length;
  const swatches = Array.from({ length: 5 }, (_, k) => {
    const part = px.slice(Math.floor((k * px.length) / 5), Math.max(Math.floor((k * px.length) / 5) + 1, Math.floor(((k + 1) * px.length) / 5)));
    const mean = [3, 4, 5].map((c) => Math.round(part.reduce((n, p) => n + p[c], 0) / part.length));
    return `#${mean.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
  });
  return { tone: STEPS.map((f) => at(f)[0]), cast, chroma, swatches };
}

/** A value read off straight lines between points (x must grow). */
function along(x: number, xs: number[], ys: number[]): number {
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) if (x <= xs[i]) return ys[i - 1] + ((ys[i] - ys[i - 1]) * (x - xs[i - 1])) / Math.max(1e-6, xs[i] - xs[i - 1]);
  return ys[ys.length - 1];
}

/** The color change that gives a video measured as `from` the vibe measured as `to`. */
export function vibeChange(from: ColorVibe, to: ColorVibe, amount: number): (r: number, g: number, b: number) => [number, number, number] {
  const s = clamp(amount, 0, 1);
  // How much lighter or darker each level gets, limited, then kept in order so no two levels ever swap.
  const xs = [0, ...from.tone, 1];
  const shift = [0, ...from.tone.map((v, i) => clamp(to.tone[i] - v, -MOST.light, MOST.light)), 0];
  shift[0] = shift[1] * 0.6;
  shift[shift.length - 1] = Math.min(0, shift[shift.length - 2]) * 0.4;
  const ys = xs.map((x, i) => clamp(x + shift[i] * s, 0, 1));
  for (let i = 1; i < ys.length; i++) ys[i] = Math.max(ys[i], ys[i - 1] + (xs[i] - xs[i - 1]) * 0.35);
  const casts = [0, 1].map((k) => BANDS.map((_, i) => clamp(to.cast[i][k] - from.cast[i][k], -MOST.cast, MOST.cast) * s));
  const strength = 1 + (clamp(to.chroma / Math.max(1e-3, from.chroma), MOST.less, MOST.more) - 1) * s * 0.7;
  const own = [0, 1].map((k) => from.cast.map((c) => c[k]));
  return (r, g, b) => {
    const [L, a, bb] = toLab(r, g, b);
    const [ta, tb] = [along(L, BANDS, own[0]), along(L, BANDS, own[1])];
    // Pure black and pure white stay clean.
    const hold = clamp(L / 0.12, 0, 1) * clamp((1 - L) / 0.06, 0, 1);
    return toRgb(clamp(along(L, xs, ys), 0, 1), ta + (a - ta) * strength + along(L, BANDS, casts[0]) * hold, tb + (bb - tb) * strength + along(L, BANDS, casts[1]) * hold);
  };
}

/** The change as a .cube file, the table video editors and ffmpeg use for color grades. */
export function cubeFile(change: (r: number, g: number, b: number) => [number, number, number], size = 25): string {
  const lines = [`LUT_3D_SIZE ${size}`];
  const n = size - 1;
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) lines.push(change(r / n, g / n, b / n).map((v) => v.toFixed(5)).join(" "));
  return `${lines.join("\n")}\n`;
}

/** The vibe in words, for the pictures the video starts from. */
export function vibeWords(v: ColorVibe): string {
  const [low, , , mid, , , high] = v.tone;
  const range = v.tone[5] - v.tone[1];
  const warm = v.cast[1][1] * 0.6 + v.cast[2][1] * 0.4;
  const pink = v.cast[1][0];
  return [
    mid > 0.68 ? "bright, airy light" : mid < 0.42 ? "dark, moody light" : "medium, natural brightness",
    range > 0.55 ? "strong contrast" : range < 0.36 ? "low, soft contrast" : "gentle contrast",
    low > 0.2 ? "faded, lifted blacks" : low < 0.08 ? "deep blacks" : "",
    high < 0.88 ? "soft highlights that never blow out" : "",
    warm > 0.012 ? "warm golden tint" : warm < -0.008 ? "cool bluish tint" : "neutral white balance",
    pink > 0.01 ? "a hint of pink" : pink < -0.01 ? "a hint of green" : "",
    v.chroma > 0.1 ? "rich, vivid colors" : v.chroma < 0.045 ? "muted, washed-out colors" : "natural color strength",
  ]
    .filter(Boolean)
    .join(", ");
}
