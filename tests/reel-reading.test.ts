import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { filmPrompt, filmTimes } from "@/lib/one-run";
import { addNote } from "@/lib/reel-notes";
import { Facts, complete, planFromFacts, settle, snap, toPrompt } from "@/lib/reel-reading";
import { nobodyIn } from "@/lib/who";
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
  const log = { idea: "The item in the hand is what she wears a moment later.", shots: [
    { start: 0, end: 0.6, nobody: true, sameAs: 0, camera: "Wide, from slightly above", place: "a street corner", hand: "the arm of whoever films reaches in from the lower left", item: "dark bead", person: "", touch: "the bead is in the fingers", moves: "the camera dips" },
    { start: 0.6, end: 1.6, nobody: false, sameAs: 1, camera: "Wide", place: "a street corner", hand: "the same arm", item: "dark bead", person: "already there", touch: "the bead is on her finger, the hand still holds it", moves: "she holds the pose" },
  ] };
  it("logs the Reel first, then writes the plan from the log, both at many pictures per second", async () => {
    answers = [says(log), says(plan("A hand reaches in and holds the ring."))];
    const { options } = await (await send()).json();
    expect(options[0].prompt).toBe("0–0.65s: A hand reaches in and holds the ring.\n0.65–1.5s: Hard cut: same frame as shot 1. She is already there.");
    expect(asked).toHaveLength(2);
    for (const a of asked) {
      expect(a.contents[0].parts[0].video_metadata).toEqual({ fps: 12 });
      expect(a.contents[0].parts.filter((p) => p.inline_data)).toHaveLength(2); // the Reel and one strip
      expect(String(a.contents[0].parts.at(-1)!.text)).toContain("Shot 2: 0.65–1.5s");
    }
    const second = String(asked[1].contents[0].parts.at(-1)!.text);
    expect(second).toContain("what she wears a moment later");
    expect(second).toContain("a ring on her finger");
    expect(second).toContain("Hands were too small");
  });
  it("still gives a plan that is true to the Reel when writing it fails", async () => {
    const down = () => ({ status: 500, body: { error: { message: "down" } } });
    answers = [says(log), down, down, down];
    const { options } = await (await send()).json();
    expect(options[0].prompt).toContain("Nobody is there.");
    expect(options[0].prompt).toContain("same frame as shot 1");
    expect(options[0].prompt).toContain("The ring is on her finger");
    expect(options[0].prompt).not.toContain("bead");
  });
  it("still reads when a model refuses the frame rate", async () => {
    answers = [() => ({ status: 400, body: { error: { message: "video_metadata.fps is not supported" } } }), says(log), says(plan("B.. ring."))];
    expect((await send()).status).toBe(200);
    expect(asked[1].contents[0].parts[0].video_metadata).toBeUndefined();
  });
});

describe("plans", () => {
  const facts = Facts.parse({ idea: "x", shots: [
    { start: 0, end: 0.65, nobody: true, item: "dark round ring" }, { start: 0.65, end: 1.5, sameAs: "1", item: "ring" },
    { start: 1.5, end: 2.25, nobody: true, item: "black sunglasses" }, { start: 2.25, end: 3.2, sameAs: 3, item: "sunglasses" },
    { start: 3.2, end: 3.8, nobody: true, item: "light blue scarf" },
  ] });
  const ends: Record<number, number> = { 0: 0.65, 1.5: 2.25, 2.25: 3.2, 3.2: 3.8 };
  const line = (start: number, action: string) => ({ start, end: ends[start] ?? start + 0.5, action });
  it("replaces any item of the Reel that is still named", () => {
    const out = complete([line(1.5, "Hard cut: a hand holds a pair of black sunglasses in a marble hall."), line(2.25, "Hard cut: the hand puts sunglasses on her head."), line(3.2, "Hard cut: POV shot holding the light blue spotted scarf.")], facts, "earring").map((l) => l.action);
    expect(out[0]).toBe("Hard cut: a hand holds the earring in a marble hall.");
    expect(out[1]).toContain("The hand puts the earring on her head");
    expect(out[2]).toBe("Hard cut: nobody is there. POV shot holding the earring.");
    expect(complete([line(0, "A hand holds the ring.")], facts, "ring")[0].action).toBe("A hand holds the ring."); // the same kind of thing
  });
  it("keeps an empty picture empty, and a pair in one frame, with the plan's own numbers", () => {
    const out = complete([line(1.5, "She stands in a hall."), line(2.25, "Hard cut: she is already there, laughing."), line(5, "Close-up on her ear.")], facts, "earring").map((l) => l.action);
    expect(nobodyIn(out[0])).toBe(true);
    expect(out[1]).toBe("Hard cut: same frame as shot 1. She is already there, laughing.");
    expect(out[2]).toBe("Close-up on her ear."); // the user's or the hook's own ending is left alone
  });
  it("reads well after \"Hard cut to\"", () => {
    expect(complete([line(1.5, "Hard cut to a POV shot holding sunglasses.")], facts, "earring")[0].action).toBe("Hard cut: nobody is there. A POV shot holding the earring.");
  });
  it("does not take a moment the hook adds for a shot of the Reel", () => {
    const [added, copied] = complete([{ ...line(1.5, "Hard cut: she tilts her head and the earring swings."), shot: 0 }, { ...line(4, "Hard cut: a hand holds it."), shot: 3 }], facts, "earring");
    expect(added.action).toBe("Hard cut: she tilts her head and the earring swings.");
    expect(nobodyIn(copied.action)).toBe(true);
  });
  it("starts without a cut and calls her the model", () => {
    expect(complete([{ ...line(0, "Hard cut: the brand's model smiles."), shot: 0 }], facts, "ring")[0].action).toBe("The model smiles.");
  });
  it("leaves the plan alone without a log, and survives a messy one", () => {
    expect(complete([line(0, "x y")], null, "ring")[0].action).toBe("x y");
    expect(planFromFacts(Facts.parse({ shots: [{ start: "0", end: "1", hand: null, person: 3 }] }), "ring").shotForShot).toHaveLength(1);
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

describe("whose hand it is", () => {
  const log = (second: object) => settle(Facts.parse({ shots: [
    { start: 0, end: 1, nobody: true, whose: "own", hand: "her left hand holds the bead" },
    { start: 1, end: 2, sameAs: 1, ...second },
  ] }));
  it("is never the model's when nobody is in the picture, and the same hand stays the same person's", () => {
    const facts = log({ whose: "own", touch: "the ring is on her finger, the same hand still holds it" });
    expect(facts.shots.map((f) => f.whose)).toEqual(["films", "films"]);
    expect(facts.shots[0].hand).toBe("the hand of the person filming holds the bead");
    const out = complete([{ start: 0, end: 1, action: "Nobody is there. The brand's model's left hand enters from the left edge, holding the ring." }, { start: 1, end: 2, action: "Hard cut, same frame as shot 1: the model is already there. Her left hand touches the ring she wears." }], facts, "ring").map((l) => l.action);
    expect(out[0]).toBe("Nobody is there. The hand of the person filming enters from the left edge, holding the ring.");
    expect(out[1]).toContain("The hand of the person filming touches the ring she wears.");
    expect(nobodyIn(out[0].replace("Nobody is there. ", ""))).toBe(true); // that person is not in the picture
  });
  it("stays hers when the Reel shows her own hand, and hers next to the other one", () => {
    const own = log({ whose: "own", hand: "her own hand lifts her hair" });
    expect(own.shots[1]).toMatchObject({ whose: "own", hand: "her own hand lifts her hair" });
    expect(complete([{ start: 1, end: 2, action: "Same frame as shot 1. Her left hand touches the ring." }], own, "ring")[0].action).toContain("Her left hand touches the ring.");
    const films = log({ whose: "films" });
    expect(complete([{ start: 1, end: 2, action: "Same frame as shot 1. She rests her hand on her hip. The same hand touches the ring." }], films, "ring")[0].action).toContain("her hand on her hip");
    const both = "Same frame as shot 1. The hand of the person filming holds the ring, her other arm hangs down.";
    expect(complete([{ start: 1, end: 2, action: both }], films, "ring")[0].action).toBe(both);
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
