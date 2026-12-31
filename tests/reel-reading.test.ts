import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { filmPrompt, filmTimes } from "@/lib/one-run";
import { addNote } from "@/lib/reel-notes";
import { checkQuestion, keepPiece, snap, toPrompt } from "@/lib/reel-reading";
import { parseReelPrompt } from "@/lib/reel-prompt";
import { videoFps } from "@/lib/gemini";
import { POST } from "@/app/api/video/read-reel/route";

const plan = (action: string) => ({ shotForShot: [{ start: 0, end: 0.6, action }, { start: 0.6, end: 1.6, action: "Hard cut: she is already there." }], hook: [{ start: 0, end: 2, action }] });
const measured = { seconds: 9, cuts: [{ time: 0.65, sway: 0.13 }, { time: 1.5, sway: 0 }] };

describe("reading a Reel", () => {
  let asked: { contents: { parts: Record<string, unknown>[] }[] }[] = [];
  let answers: (() => { status: number; body: unknown })[] = [];
  const says = (json: unknown) => () => ({ status: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify(json) }] } }] } });
  beforeEach(() => {
    asked = [];
    vi.stubEnv("GEMINI_API_KEY", "test");
    vi.stubEnv("GEMINI_FREE_API_KEY", "");
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      asked.push(JSON.parse(String(init.body)));
      const { status, body } = answers.shift()!();
      return new Response(JSON.stringify(body), { status });
    });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  const send = () => {
    const form = new FormData();
    form.set("reference", new File([new Uint8Array(10)], "reel.mp4", { type: "video/mp4" }));
    form.set("types", '["ring"]');
    form.set("measured", JSON.stringify(measured));
    form.append("strip", new File([new Uint8Array(4)], "shot-1.jpg", { type: "image/jpeg" }));
    form.set("notes", '["Hands were too small"]');
    return POST(new Request("http://x", { method: "POST", body: form }));
  };
  it("watches at many pictures per second, uses the measured cuts, and returns the checked plan", async () => {
    answers = [says(plan("A hand holds the ring.")), says(plan("Another person's hand holds the ring."))];
    const { options } = await (await send()).json();
    expect(options[0].prompt).toBe("0–0.65s: Another person's hand holds the ring.\n0.65–1.5s: Hard cut: she is already there.");
    expect(asked).toHaveLength(2);
    const parts = asked[0].contents[0].parts;
    expect(parts[0].video_metadata).toEqual({ fps: 12 });
    const text = String(parts.at(-1)!.text);
    expect(text).toContain("Shot 2: 0.65–1.5s");
    expect(text).toContain("0.65s"); // where the camera moves
    expect(text).toContain("Hands were too small");
    expect(parts.filter((p) => p.inline_data)).toHaveLength(2); // the Reel and one strip
  });
  it("keeps the first plan when the check puts the Reel's own item back", async () => {
    answers = [says(plan("A hand holds the ring.")), says(plan("A hand holds sunglasses."))];
    const { options } = await (await send()).json();
    expect(options[0].prompt).toContain("holds the ring");
    expect(options[1].prompt).toContain("holds the ring");
  });
  it("keeps the first plan when the check fails", async () => {
    const down = () => ({ status: 500, body: { error: { message: "down" } } });
    answers = [says(plan("A hand holds the ring.")), down, down, down];
    const { options } = await (await send()).json();
    expect(options[0].prompt).toContain("A hand holds the ring.");
  });
  it("still reads when a model refuses the frame rate", async () => {
    answers = [() => ({ status: 400, body: { error: { message: "video_metadata.fps is not supported" } } }), says(plan("A.. ring.")), says(plan("B.. ring."))];
    expect((await send()).status).toBe(200);
    expect(asked[1].contents[0].parts[0].video_metadata).toBeUndefined();
  });
});

describe("plans", () => {
  it("chooses per plan, and only when the piece was lost", () => {
    const a = { shotForShot: [{ start: 0, end: 1, action: "holds the earring" }], hook: [{ start: 0, end: 1, action: "holds the earring" }] };
    const b = { shotForShot: [{ start: 0, end: 1, action: "holds a bag" }], hook: [{ start: 0, end: 1.2, action: "her earrings swing" }] };
    expect(keepPiece(a, b, "earring")).toEqual({ shotForShot: a.shotForShot, hook: b.hook });
  });
  it("tells the check that the brand's piece replaces every item in the Reel", () => {
    expect(checkQuestion(plan("x x"), { one: "ring", pieces: "a ring", noModel: false, model: "", measured: null, notes: [] })).toContain("is the ring, and the person is the brand's model");
  });
  it("snaps near times to the measured cuts and leaves the user's own beats alone", () => {
    expect(snap([{ start: 0.6, end: 1.4, action: "xx" }, { start: 4, end: 6, action: "yy" }], measured)).toMatchObject([{ start: 0.65, end: 1.5 }, { start: 4, end: 6 }]);
  });
  it("writes times the prompt box can read back, to the hundredth", () => {
    expect(parseReelPrompt(toPrompt([{ start: 0, end: 0.65, action: "A" }, { start: 0.65, end: 1.5, action: "B b" }]))[0]).toMatchObject({ start: 0 });
  });
  it("looks closely at short videos and lightly at long ones", () => {
    expect([videoFps(5), videoFps(30), videoFps(600)]).toEqual([12, 8, 2]);
  });
});

describe("filming in one go", () => {
  it("films each shot a little longer than needed and fills whole seconds", () => {
    const { lengths, starts, total } = filmTimes([{ seconds: 0.65 }, { seconds: 1.5 }, { seconds: 4 }]);
    expect(lengths[0]).toBe(1);
    expect(starts).toEqual([0, 1, 2.8]);
    expect(total).toBe(8);
    expect(Math.round(lengths.reduce((a, b) => a + b, 0) * 10) / 10).toBe(8);
  });
  it("numbers the pictures, keeps the jewelry exact and repeats what went wrong", () => {
    const shots = [{ prompt: "A hand", motion: "", seconds: 1 }, { prompt: "Hard cut: she is there", motion: "She holds still.", seconds: 1 }];
    const text = filmPrompt({ shots, jewelry: "a ring on her finger", noModel: false, products: 2, steady: true, fixes: ["Shot 2: she must not walk in."] });
    expect(text).toContain("Images 1 to 2 show exactly how shots 1 to 2 start");
    expect(text).toContain("Images 3 to 4 show the real jewelry (a ring on her finger)");
    expect(text).toContain("HARD CUT. Shot 2");
    expect(text).toContain("she must not walk in");
    expect(text).not.toMatch(/rose|earring|street/i); // nothing from one Reel is built in
  });
});

describe("remembered corrections", () => {
  it("keeps the newest first, once each", () => {
    expect(addNote(["Hands too small"], "  the LIGHT changes ")).toEqual(["the LIGHT changes", "Hands too small"]);
    expect(addNote(["Hands too small", "b b b"], "hands too small")).toEqual(["hands too small", "b b b"]);
    expect(addNote([], "x")).toEqual([]);
  });
});

describe("photos sent to the AI", () => {
  it("are never marked as video, whatever place they have in the list", async () => {
    const { fileToPart } = await import("@/lib/gemini");
    const photo = new File([new Uint8Array(3)], "a.jpg", { type: "image/jpeg" });
    expect(await fileToPart(photo, { fps: 5 })).not.toHaveProperty("video_metadata");
    expect(await fileToPart(new File([new Uint8Array(3)], "a.mp4", { type: "video/mp4" }), { fps: 5 })).toHaveProperty("video_metadata", { fps: 5 });
  });
});
