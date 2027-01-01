import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";

vi.setConfig({ testTimeout: 90_000 }); // real picture work on full-size pictures

const ai = vi.hoisted(() => ({ json: async (q: string): Promise<unknown> => { void q; return null; }, paint: async (crop: Buffer): Promise<string> => crop.toString("base64"), prompt: "" }));
vi.mock("../lib/gemini", async (real) => ({
  ...(await real<typeof import("../lib/gemini")>()),
  askBoth: async (parts: { text?: string }[], read: (a: unknown) => unknown) => ({ value: read(await ai.json(parts.map((p) => p.text ?? "").join("")).catch(() => null)), why: "" }),
  generateImage: async (parts: ({ text: string } | { inline_data: { data: string } })[]) => {
    ai.prompt = parts.map((p) => ("text" in p ? p.text : "")).join("\n");
    const photo = parts.find((p) => "inline_data" in p) as { inline_data: { data: string } };
    return ai.paint(Buffer.from(photo.inline_data.data, "base64"));
  },
}));
import { closeUpFromWornPhoto, frameAround, layOver, type CloseUpInfo } from "../lib/closeup";
import { heldOrLying } from "../lib/worn";
import type { JewelryType } from "../lib/brief";

/*
 * Stand-ins: the real piece is pure red on blue "skin". The AI paints a green place and, like the real one, redraws the
 * piece a little moved, a little bigger and in another red. SAM marks anything red.
 */
const REAL = "#ff0000", REDRAWN = "#c80050";
const url = (b: Buffer) => `data:image/png;base64,${b.toString("base64")}`;
const svg = (w: number, h: number, body: string) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`)).png().toBuffer();
type Shape = (fill: string) => string;
const shapes: Record<JewelryType, { w: number; h: number; x: number; y: number; draw: Shape }> = {
  // A front-and-back earring: a rose, a gap of skin, then a stem with a leaf.
  earring: { w: 1366, h: 2048, x: 640, y: 700, draw: (f) => `<g fill="${f}"><circle cx="0" cy="0" r="60"/><rect x="5" y="95" width="26" height="330"/><ellipse cx="70" cy="170" rx="50" ry="26"/></g>` },
  ring: { w: 1000, h: 1000, x: 720, y: 480, draw: (f) => `<g fill="none" stroke="${f}" stroke-width="26"><ellipse cx="0" cy="0" rx="90" ry="55"/></g>` },
  bracelet: { w: 1200, h: 800, x: 500, y: 400, draw: (f) => `<g fill="none" stroke="${f}" stroke-width="40"><ellipse cx="0" cy="0" rx="220" ry="90"/></g>` },
  necklace: { w: 1200, h: 800, x: 600, y: 240, draw: (f) => `<path d="M -480 0 Q 0 560 480 0" fill="none" stroke="${f}" stroke-width="22"/>` },
};
const photoOf = async (t: JewelryType) => { const s = shapes[t]; return svg(s.w, s.h, `<rect width="${s.w}" height="${s.h}" fill="#3050a0"/><g transform="translate(${s.x} ${s.y})">${s.draw(REAL)}</g>`); };
const px = async (b: Buffer) => sharp(b).removeAlpha().raw().toBuffer({ resolveWithObject: true });

/** Where anything red is. */
async function reds(b: Buffer) {
  const { data, info } = await px(b);
  const m = Buffer.alloc(info.width * info.height);
  for (let i = 0; i < m.length; i++) m[i] = data[i * 3] > 150 && data[i * 3 + 1] < 70 && data[i * 3 + 2] < 110 ? 255 : 0;
  return sharp(m, { raw: { width: info.width, height: info.height, channels: 1 } }).png().toBuffer();
}
/** Repaints the crop: everything green, the piece moved by (dx, dy), scaled, and in the other red. */
function painter(scale: number, dx: number, dy: number) {
  return async (crop: Buffer) => {
    const mask = await reds(crop);
    const { width: w = 0, height: h = 0 } = await sharp(crop).metadata();
    const red = await sharp({ create: { width: w, height: h, channels: 3, background: REDRAWN } }).joinChannel(await sharp(mask).extractChannel(0).toBuffer()).png().toBuffer();
    const W2 = Math.round(w * scale), H2 = Math.round(h * scale);
    const big = await sharp(red).resize(W2, H2, { fit: "fill" }).png().toBuffer();
    const left = Math.round((w - W2) / 2 + dx), top = Math.round((h - H2) / 2 + dy);
    const canvas = await sharp({ create: { width: w + 400, height: h + 400, channels: 3, background: "#20a040" } }).composite([{ input: big, left: left + 200, top: top + 200 }]).png().toBuffer();
    return url(await sharp(canvas).extract({ left: 200, top: 200, width: w, height: h }).png().toBuffer());
  };
}
async function run(type: JewelryType, description = "") {
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (u: string, init: RequestInit) => {
    calls.push(u);
    const { image_url } = JSON.parse(String(init.body)) as { image_url: string };
    return new Response(JSON.stringify({ masks: [{ url: url(await reds(Buffer.from(image_url.split(",")[1], "base64"))) }], scores: [0.9] }), { status: 200 });
  });
  const out = await closeUpFromWornPhoto({ mime_type: "image/png", data: (await photoOf(type)).toString("base64") }, "a sunny street", type, description);
  const { data, info } = await px(Buffer.from(out.split(",")[1], "base64"));
  let real = 0, redrawn = 0, old = 0;
  for (let i = 0; i < info.width * info.height; i++) {
    const [r, g, b] = [data[i * 3], data[i * 3 + 1], data[i * 3 + 2]];
    if (r > 225 && g < 40 && b < 40) real++;
    else if (r > 170 && g < 40 && b > 50 && b < 110) redrawn++;
    else if (b > 130 && r < 80) old++;
  }
  return { size: [info.width, info.height], real, redrawn, old: old / (info.width * info.height), calls };
}

describe("close-ups with the real piece", () => {
  beforeEach(() => vi.stubEnv("FAL_KEY", "test"));
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it.each(["earring", "ring", "bracelet", "necklace"] as const)("%s: shows the real piece in the new place, and nothing of the redrawn one", async (type) => {
    ai.paint = painter(1.04, 9, -7);
    const r = await run(type);
    expect(r.size).toEqual([864, 1536]);
    expect(r.real).toBeGreaterThan(4000);
    expect(r.redrawn / r.real).toBeLessThan(0.02);
    expect(r.old).toBeLessThan(0.05); // the old photo is gone
    expect(r.calls.every((u) => u.includes("sam-3"))).toBe(true);
    expect(ai.prompt).toContain("a sunny street");
  });

  const photoBody = { lowest: 640, collarbones: 70, armpits: 350, bust: 490, waist: 850, on: "the front of the dress" };
  const bodies = (now: object) => { let n = 0; return async (q: string) => (q.includes("point at these heights") ? (n++ % 2 ? now : photoBody) : null); };

  it("measures how long a necklace is, tells the AI, and stops when a plain chain is shorter", async () => {
    ai.paint = painter(1, 0, 0);
    ai.json = bodies(photoBody);
    await run("necklace");
    expect(ai.prompt).toMatch(/lowest point is \d\d% of the way down the photo/);
    expect(ai.prompt).toContain("its lowest point hangs below the bust, about halfway down to the waist, lying on the front of the dress");
    await run("necklace", "Length: it ends at the waist. A gold chain.");
    expect(ai.prompt).toContain("it ends at the waist."); // the brand's own correction wins
    expect(ai.prompt).not.toContain("below the bust");
    ai.paint = painter(0.7, 0, 0);
    await expect(run("necklace")).rejects.toThrow("another length"); // a smaller loop on the same body
    ai.paint = painter(1, 0, 0);
    ai.json = bodies({ ...photoBody, collarbones: 300, armpits: 560, bust: 660, waist: 880 });
    await expect(run("necklace")).rejects.toThrow("another length"); // the same place in the picture, but higher on her body
    await run("ring"); // only necklaces are asked about
    expect(ai.prompt).not.toContain("LENGTH");
    ai.json = async () => { throw new Error("busy"); };
    await run("necklace"); // a busy reader never blocks the picture
    ai.json = async () => null;
  });

  it("hangs a pendant at its own place on the body, from where the new hair lets the chain out", async () => {
    // The photo: a long chain from the top edge and a pendant. The new picture: she is further away, the chain comes out
    // from under her hair at 380, and the AI hung the pendant too high.
    const draw = (x: number, top: number, hang: number, low: number, half: number, f: string) => `<g fill="${f}" stroke="${f}" stroke-width="4"><path d="M ${432 - x} ${top} L ${432 - 30} ${hang} M ${432 + x} ${top} L ${432 + 30} ${hang}" fill="none"/><rect x="${432 - half}" y="${hang - 2}" width="${half * 2}" height="${low - hang}"/></g>`;
    const flat = (body: string, back: string) => svg(864, 1536, `<rect width="864" height="1536" fill="${back}"/>${body}`);
    const only = async (body: string) => sharp(await flat(body, "#000")).extractChannel(0).threshold(100).raw().toBuffer();
    const mine = (f: string) => draw(250, 0, 780, 980, 55, f), theirs = (f: string) => draw(150, 380, 790, 980, 60, f);
    const out = await layOver(await flat(mine("#e0b040"), "#101014"), await only(mine("#fff")), await flat(theirs("#b08030"), "#205038"), await only(theirs("#fff")), "necklace", 1, { low: 0.75, scale: 0.9 });
    const gold = (x: number, y: number) => out[(y * 864 + x) * 3] > 130;
    expect(gold(432, 1120)).toBe(true); // the pendant hangs at 75% of the height now
    expect(gold(432, 1165)).toBe(false);
    expect(gold(432, 860)).toBe(false); // and nothing is left where the AI had it
    const line = (y: number) => Array.from({ length: 864 }, (_, x) => x).filter((x) => gold(x, y));
    for (const y of [420, 600, 800]) { expect(line(y).some((x) => x < 420), `${y}`).toBe(true); expect(line(y).some((x) => x > 444), `${y}`).toBe(true); }
    for (const y of [60, 200, 360]) expect(line(y), `${y}`).toEqual([]); // never over her hair or face
    expect(Math.abs(line(400)[0] - 285)).toBeLessThan(12); // it starts where the new picture's chain comes out
  });

  it("tells the camera where the piece is and what is near, so it can film the picture as it is", async () => {
    ai.paint = painter(1, 0, 0);
    const info: CloseUpInfo = { tell: [] };
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
      const { image_url, prompt } = JSON.parse(String(init.body)) as { image_url: string; prompt: string };
      const px = Buffer.from(image_url.split(",")[1], "base64"), { width: w = 0, height: h = 0 } = await sharp(px).metadata();
      // The person is the right half of the picture.
      const mask = prompt === "person" ? await svg(w, h, `<rect width="${w}" height="${h}" fill="#000"/><rect x="${w / 2}" width="${w / 2}" height="${h}" fill="#fff"/>`) : prompt === "arm" ? null : await reds(px);
      return new Response(JSON.stringify({ masks: mask ? [{ url: url(mask) }] : [], scores: [0.9] }), { status: 200 });
    });
    await closeUpFromWornPhoto({ mime_type: "image/png", data: (await photoOf("bracelet")).toString("base64") }, "a sunny street", "bracelet", "", info);
    expect(info.at?.x).toBeGreaterThan(0.3);
    expect(info.at?.x).toBeLessThan(0.7);
    const front = await sharp(Buffer.from(info.front!.split(",")[1], "base64")).extractChannel(0).raw().toBuffer({ resolveWithObject: true });
    expect([front.info.width, front.info.height]).toEqual([216, 384]);
    const on = (x: number, y: number) => front.data[Math.round(y * 384) * 216 + Math.round(x * 216)] > 127;
    expect(on(0.9, 0.2)).toBe(true); // her
    expect(on(0.05, 0.2)).toBe(false); // behind her
    let left = 0;
    for (let y = 0; y < 384; y++) for (let x = 0; x < 100; x++) if (front.data[y * 216 + x] > 127) left++;
    expect(left).toBeGreaterThan(50); // the part of the bracelet beside her moves with her
  });

  it("tells the AI the photo's own framing, which wins over the scene", async () => {
    ai.paint = painter(1, 0, 0);
    ai.json = async (q) => (q.includes("how this photo is framed") ? { framing: "A forearm from the top left to the bottom right. No face." } : null);
    await run("bracelet");
    expect(ai.prompt).toContain("FRAMING OF THE PHOTO, which stays: A forearm from the top left to the bottom right. No face. The middle of the bracelet is 50% from the left");
    expect(ai.prompt.indexOf("FRAMING")).toBeLessThan(ai.prompt.indexOf("a sunny street"));
    ai.json = async () => null;
    await run("ring");
    expect(ai.prompt).toContain("FRAMING OF THE PHOTO, which stays: The middle of the ring");
  });

  it("turns a round piece by its colors, all the way", async () => {
    // A round red stone with a gold leaf on one side: its outline alone doesn't tell which way it is turned.
    const scene = (deg: number, back: string) => svg(864, 1536, `<rect width="864" height="1536" fill="${back}"/><g transform="translate(432 768) rotate(${deg})"><circle r="150" fill="#c83040"/><path d="M -150 0 A 150 150 0 0 1 150 0 Q 0 -60 -150 0" fill="#d8b050"/></g>`);
    const round = await sharp(await svg(864, 1536, `<rect width="864" height="1536" fill="#000"/><circle cx="432" cy="768" r="150" fill="#fff"/>`)).extractChannel(0).raw().toBuffer();
    for (const deg of [65, -120]) {
      const out = await layOver(await scene(0, "#c0a090"), round, await scene(deg, "#604030"), round, "ring");
      const a = ((deg - 90) * Math.PI) / 180; // where the leaf points now
      const at = (r: number) => { const i = (Math.round(768 + Math.sin(a) * r) * 864 + Math.round(432 + Math.cos(a) * r)) * 3; return out[i + 1]; };
      expect(at(120), `${deg}`).toBeGreaterThan(140); // gold
      expect(at(-120), `${deg}`).toBeLessThan(90); // red
    }
  });

  it("moves each end of an open cuff to where the new wrist has it, and follows the light", async () => {
    // A tall end and a short end. On the new wrist they stand 24 pixels further apart, in the shade.
    const ends = (apart: number, fill: string, back: string) => svg(864, 1536, `<rect width="864" height="1536" fill="${back}"/><g fill="${fill}"><rect x="260" y="560" width="40" height="400"/><rect x="${500 + apart}" y="700" width="160" height="34"/></g>`);
    const only = async (apart: number) => sharp(await ends(apart, "#fff", "#000")).extractChannel(0).raw().toBuffer();
    const out = await layOver(await ends(0, "#c8c8cc", "#e8c0a8"), await only(0), await ends(24, "#6a6a5c", "#603820"), await only(24), "bracelet");
    const at = (x: number, y: number) => out[(y * 864 + x) * 3 + 2]; // the metal is gray, the skin has little blue
    expect(at(675, 717)).toBeGreaterThan(90); // the short end reaches as far as on the new wrist
    expect(at(280, 760)).toBeGreaterThan(90);
    expect(at(280, 760)).toBeLessThan(190); // darker than in the bright photo
  });

  it("turns a ring with the hand, and leaves an earring hanging", async () => {
    const turned = (deg: number) => async (crop: Buffer) => {
      const { width: w = 0, height: h = 0 } = await sharp(crop).metadata();
      const red = await sharp({ create: { width: w, height: h, channels: 3, background: REDRAWN } }).joinChannel(await sharp(await reds(crop)).extractChannel(0).toBuffer()).png().toBuffer();
      const r = await sharp(red).rotate(deg, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer({ resolveWithObject: true });
      const back = await sharp({ create: { width: r.info.width, height: r.info.height, channels: 3, background: "#20a040" } }).composite([{ input: r.data }]).png().toBuffer();
      const big = await sharp({ create: { width: 2400, height: 2400, channels: 3, background: "#20a040" } }).composite([{ input: back, left: (2400 - r.info.width) >> 1, top: (2400 - r.info.height) >> 1 }]).png().toBuffer();
      return url(await sharp(big).extract({ left: (2400 - w) >> 1, top: (2400 - h) >> 1, width: w, height: h }).png().toBuffer());
    };
    for (const deg of [65, -40, 170]) {
      ai.paint = turned(deg);
      const r = await run("ring");
      expect(r.real, `${deg}`).toBeGreaterThan(4000);
      expect(r.redrawn / r.real, `${deg}`).toBeLessThan(0.03);
    }
    ai.paint = turned(60);
    await expect(run("earring")).rejects.toThrow(/line up/); // an earring that hangs sideways is a wrong picture
  });

  it("stops when the new picture doesn't match the photo", async () => {
    ai.paint = async (crop) => url(await sharp(crop).composite([{ input: await svg(300, 300, `<circle cx="150" cy="150" r="140" fill="${REDRAWN}"/>`), left: 20, top: 20 }]).png().toBuffer());
    await expect(run("earring")).rejects.toThrow(/line up|another size/);
  });
  it("stops when the new picture has no piece, or the photo has none", async () => {
    ai.paint = async (crop) => { const m = await sharp(crop).metadata(); return url(await svg(m.width!, m.height!, `<rect width="100%" height="100%" fill="#20a040"/>`)); };
    await expect(run("ring")).rejects.toThrow("has no ring");
  });

  it("goes past the photo's edge only when the piece needs it", () => {
    const small = frameAround(1200, 800, { x0: 500, y0: 300, x1: 700, y1: 500 }, { x0: 550, y0: 350, x1: 650, y1: 450 });
    expect(small.top).toBe(0);
    expect(small.height).toBe(800);
    const wide = frameAround(1200, 800, { x0: 0, y0: 0, x1: 1199, y1: 699 }, { x0: 100, y0: 300, x1: 1099, y1: 599 });
    expect(wide.top).toBeLessThan(0);
    expect(wide.width / wide.height).toBeCloseTo(9 / 16, 2);
    expect(frameAround(1366, 2048, { x0: 600, y0: 600, x1: 760, y1: 1100 }, { x0: 600, y0: 700, x1: 760, y1: 1100 }, 1300).height).toBe(1300);
  });

  it("knows when the jewelry is not being worn", () => {
    for (const t of ["Close-up: a hand holds the ring up to the light", "Macro of the necklace lying on a stone", "Close-up of the bracelet in an open palm", "She holds up the earring"]) expect(heldOrLying(t), t).toBe(true);
    for (const t of ["Close-up of her ear, she wears the earring and there is no hand", "Close-up of her hand, the ring catches the sun", "Macro of the necklace on her neck", "Close-up of her wrist, the bracelet moves", "She slowly turns her head and the earring swings", "Close-up, she holds her hair back, the earring shines"]) expect(heldOrLying(t), t).toBe(false);
  });
});
