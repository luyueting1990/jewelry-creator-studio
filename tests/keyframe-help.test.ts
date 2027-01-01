import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sent = vi.hoisted(() => ({ parts: [] as unknown[], checks: [] as unknown[][], charged: [] as number[], owner: false, pick: { index: -1 } as { index: number } | null, exact: null as string | null }));
vi.mock("@/lib/limits", () => ({ checkLimitUnlessOwner: async () => null }));
vi.mock("@/lib/credits", () => ({ chargeCredits: async (n: number) => { sent.charged.push(n); return null; }, currentUserIsOwner: async () => sent.owner, currentUserId: async () => "u1", refundCredits: async () => {} }));
vi.mock("@/lib/pass", () => ({ checkVideoPass: (_: string, pass: string) => pass === "p", videoPass: () => "p" }));
vi.mock("@/lib/closeup", () => ({ closeUpFromWornPhoto: async () => { if (sent.exact) return sent.exact; throw new Error("flagged by a content checker"); } }));
vi.mock("@/lib/gemini", async (real) => ({
  ...(await real<typeof import("@/lib/gemini")>()),
  hasGeminiKey: () => true,
  describePiece: async () => "a red rose earring",
  generateJson: async () => sent.pick,
  // The reader sees the piece on a person in the photo `pick` names, and nowhere when that is -1.
  askBoth: async (parts: { text?: string }[], read: (a: unknown) => unknown) => { const count = parts.filter((p) => /^Photo \d+:$/.test(p.text ?? "")).length, pick = sent.pick; return { value: pick ? read({ photos: Array.from({ length: count }, (_, n) => ({ n, shows: true, worn: pick.index >= 0, whole: true, sharp: true, box: n === pick.index ? [100, 100, 900, 900] : [400, 400, 500, 500] })) }) : null, why: "" }; },
  generateImage: async (parts: unknown[]) => { sent.parts = parts; return "data:image/png;base64,AAAA"; },
  checkJewelryMatch: async (...a: unknown[]) => { sent.checks.push(a); return { match: true, major: false, problems: "" }; },
}));

import { POST } from "../app/api/video/keyframe/route";

const pic = (name: string, body: string) => new File([body], name, { type: "image/jpeg" });
async function make(shot: string, helps: [string, string][], type = "earring", more: Record<string, string> = {}) {
  const form = new FormData();
  form.set("types", JSON.stringify([type]));
  Object.entries(more).forEach(([k, v]) => form.set(k, v));
  form.set("brief", JSON.stringify({ lighting: "day", framing: "close", pose: "still", background: "studio wall", palette: ["red"], mood: "joyful", camera: "static" }));
  form.set("shot", shot);
  form.set("pass", "p");
  form.append("product0", pic("p.jpg", "PRODUCT"));
  helps.forEach(([, body]) => form.append("help", pic("h.jpg", body)));
  form.set("helpNames", JSON.stringify(helps.map(([n]) => n)));
  const res = await POST(new Request("http://x/api", { method: "POST", body: form }));
  return { status: res.status, json: await res.json(), text: JSON.stringify(sent.parts) };
}
const b64 = (s: string) => Buffer.from(s).toString("base64");

describe("scene pictures with help photos", () => {
  beforeEach(() => { sent.parts = []; sent.checks = []; });
  it("uses only the photos the scene mentions", async () => {
    const r = await make("A hand holds @rose next to her ear on the street", [["rose", "ROSEPIC"], ["background", "BACKPIC"]]);
    expect(r.json.error).toBeUndefined();
    expect(r.status).toBe(200);
    expect(r.text).toContain(b64("ROSEPIC"));
    expect(r.text).not.toContain(b64("BACKPIC"));
    expect(r.text).toContain('HELP PHOTO \\"rose\\"');
    expect(r.text).not.toContain("@rose");
    expect(String(sent.checks[0][2])).toContain("hand holds rose");
  });
  it("changes nothing when no help photo is mentioned", async () => {
    const r = await make("She turns her head", [["rose", "ROSEPIC"]]);
    expect(r.status).toBe(200);
    expect(r.text).not.toContain("HELP PHOTO");
    expect(sent.checks[0][2]).toBeUndefined();
  });
});

describe("close-ups keep the real piece", () => {
  beforeEach(() => { sent.parts = []; sent.checks = []; sent.pick = { index: 0 }; sent.exact = null; });
  afterEach(() => { sent.pick = { index: -1 }; sent.exact = null; });
  it("uses the picture with the real earring", async () => {
    sent.exact = "data:image/jpeg;base64,REAL";
    const r = await make("Close-up of her ear", []);
    expect(r.json.image).toBe("data:image/jpeg;base64,REAL");
    expect(sent.parts).toEqual([]);
  });
  it("says so and draws nothing when the real earring can't be kept", async () => {
    const r = await make("Close-up of her ear", []);
    expect(r.status).toBe(502);
    expect(r.json.error).toContain("couldn't keep your real earring");
    expect(sent.parts).toEqual([]);
  });
  it.each([["ring", "Close-up of a hand, the ring catches the sun"], ["bracelet", "Close-up of her wrist with the bracelet"], ["necklace", "Close-up of the necklace on her neck"]])("does the same for a %s", async (type, shot) => {
    sent.exact = "data:image/jpeg;base64,REAL";
    expect((await make(shot, [], type)).json.image).toBe("data:image/jpeg;base64,REAL");
    sent.exact = null;
    const r = await make(shot, [], type);
    expect(r.json.error).toContain(`couldn't keep your real ${type}`);
    expect(sent.parts).toEqual([]);
  });
  it("tells the user when the AI has to draw it: held in a hand, or no model", async () => {
    sent.exact = "data:image/jpeg;base64,REAL";
    const held = await make("Close-up: a hand holds the ring up to the light", [], "ring");
    expect(held.json.image).not.toContain("REAL");
    expect(held.json.warning).toContain("drew your ring");
    expect((await make("Close-up of the ring", [], "ring", { noModel: "1" })).json.warning).toContain("drew your ring");
    expect((await make("Close-up. Nobody is there yet, only a hand with the earring", [])).json.warning).toContain("drew your earring");
  });
  it("still uses the real photo when the reader is busy", async () => {
    sent.pick = null;
    sent.exact = "data:image/jpeg;base64,REAL";
    expect((await make("Close-up of her ear", [])).json.image).toBe("data:image/jpeg;base64,REAL");
  });
  it("draws the picture as before when no photo shows it worn", async () => {
    sent.pick = { index: -1 };
    const r = await make("Close-up of her ear", []);
    expect(r.status).toBe(200);
    expect(sent.parts).not.toEqual([]);
    expect(r.json.warning).toContain("none of your photos shows it being worn");
  });
});

describe("pictures of a transformation", () => {
  const at = async (shot: string, stage?: string) => {
    sent.parts = [];
    sent.checks = [];
    const form = new FormData();
    form.set("types", '["earring"]');
    form.set("brief", JSON.stringify({ lighting: "day", framing: "close", pose: "still", background: "studio wall", palette: ["red"], mood: "joyful", camera: "static" }));
    form.set("shot", shot);
    form.set("pass", "p");
    if (stage) form.set("stage", stage);
    form.append("product0", pic("p.jpg", "PRODUCT"));
    if (stage && stage !== "before") form.append("same", pic("s.jpg", "STARTPIC"));
    form.append("help", pic("h.jpg", "ROSEPIC"));
    form.set("helpNames", '["rose"]');
    await POST(new Request("http://x/api", { method: "POST", body: form }));
    return JSON.stringify(sent.parts);
  };
  const rose = "The rose turns into the earring in her hand";
  it("shows only the rose first, without the jewelry", async () => {
    const text = await at(rose);
    expect(text).toContain("MOMENT BEFORE THE CHANGE");
    expect(text).toContain("NO jewelry anywhere");
    expect(text).not.toContain(b64("PRODUCT"));
    expect(sent.checks).toHaveLength(0);
  });
  it("then one half-changed thing, then the real jewelry, both from the first picture", async () => {
    const mid = await at(rose, "middle");
    expect(mid).toContain("HALFWAY");
    expect(mid).not.toContain(b64("PRODUCT")); // photos of it being worn would put a second one on her
    expect(mid).toContain(b64("STARTPIC"));
    expect(sent.checks).toHaveLength(0);
    const end = await at(rose, "after");
    expect(end).toContain("CHANGE IS FINISHED");
    expect(mid).toContain("every hand and finger exactly the same");
    expect(end).toContain("unless the Shot says they let go or leave");
    expect(sent.checks).toHaveLength(1);
  });
  it("uses a help photo only for the first picture, and shows one thing at a time halfway", async () => {
    const shot = "A hand holds @rose next to her ear. The rose turns into the earring in the fingers. The fingers let go and it hangs from her ear.";
    expect(await at(shot)).toContain(b64("ROSEPIC"));
    const mid = await at(shot, "middle");
    expect(mid).not.toContain(b64("ROSEPIC"));
    expect(mid).not.toContain("HELP PHOTO");
    expect(mid).toContain("nothing of the real rose is left");
    expect(mid).toContain("the earring is not worn, held or lying anywhere else yet");
    expect(mid).not.toContain("how they sit on the ear");
    // the photos of it being worn stay out, its design is told in words
    expect(mid).not.toContain(b64("PRODUCT"));
    expect(mid).toContain("in words");
    expect(mid).not.toContain("hangs from her ear");
    expect(await at(shot, "after")).toContain("hangs from her ear");
    expect(mid).toContain("there is no second earring");
    // not only for earrings or for things in a hand: a thing that is already worn may change where it is
    const ring = await at("A red thread is tied around her finger. The thread turns into the ring on her finger. She waves.", "middle");
    expect(ring).toContain("there is no second ring");
    expect(ring).toContain("already on the body");
    expect(ring).not.toContain("She waves");
    expect(ring).not.toContain("bare");
    expect(await at(shot, "after")).toContain(b64("PRODUCT"));
    expect(await at(shot, "after")).not.toContain(b64("ROSEPIC"));
  });
  it("never happens when the scene doesn't say so", async () => {
    expect(await at("A hand holds the earring", "middle")).not.toMatch(/HALFWAY|THE CHANGE/);
  });
});

describe("what the pictures of a video cost", () => {
  const at = async (pass: string, more: Record<string, string | File> = {}) => {
    sent.charged = [];
    const form = new FormData();
    form.set("types", '["earring"]');
    form.set("brief", JSON.stringify({ lighting: "day", framing: "close", pose: "still", background: "studio wall", palette: ["red"], mood: "joyful", camera: "static" }));
    form.set("shot", "She turns her head");
    form.set("pass", pass);
    form.append("product0", pic("p.jpg", "PRODUCT"));
    Object.entries(more).forEach(([k, v]) => form.append(k, v));
    const res = await POST(new Request("http://x/api", { method: "POST", body: form }));
    return { status: res.status, pass: (await res.json()).pass };
  };
  beforeEach(() => { sent.owner = false; });
  it("charges the whole video with the first picture, and nothing for the rest", async () => {
    expect((await at("")).pass).toBe("p");
    expect(sent.charged).toEqual([3]);
    await at("p", { anchor: pic("a.jpg", "A") });
    await at("p", { fix: "smaller hand" });
    expect(sent.charged).toEqual([]);
  });
  it("never charges a whole video for changing one picture of an old one", async () => {
    expect((await at("old", { anchor: pic("a.jpg", "A") })).status).toBe(403);
    expect((await at("old", { fix: "smaller hand" })).status).toBe(403);
    expect(sent.charged).toEqual([]);
    sent.owner = true;
    expect((await at("old", { fix: "smaller hand" })).status).toBe(200);
  });
});

describe("scenes with only a hand", () => {
  beforeEach(() => { sent.parts = []; sent.checks = []; });
  it("adds no model and no jewelry the scene doesn't name", async () => {
    const r = await make("A hand holds one real dark red rose on an empty street", []);
    expect(r.text).toContain("NOBODY IS IN THIS PICTURE");
    expect(r.text).toContain("no jewelry in this picture");
    expect(r.text).not.toContain("PIECE 1 (");
    expect(sent.checks).toHaveLength(0);
  });
  it("keeps the jewelry when the hand holds it", async () => {
    const r = await make("A hand holds the earring on an empty street", []);
    expect(r.text).toContain("NOBODY IS IN THIS PICTURE");
    expect(r.text).toContain("PIECE 1 (");
    expect(sent.checks).toHaveLength(1);
  });
  it("still adds the model everywhere else", async () => {
    expect((await make("She turns her head", [])).text).not.toContain("NOBODY IS IN THIS PICTURE");
  });
});

describe("changing one thing in a picture", () => {
  const ask = async (extra: Record<string, string | File>) => {
    sent.parts = [];
    const form = new FormData();
    form.set("types", '["earring"]');
    form.set("brief", JSON.stringify({ lighting: "day", framing: "close", pose: "still", background: "street", palette: ["red"], mood: "joyful", camera: "static" }));
    form.set("shot", "Close-up of her ear, she is wearing the earring");
    form.set("pass", "p");
    form.append("product0", pic("p.jpg", "PRODUCT"));
    Object.entries(extra).forEach(([k, v]) => form.set(k, v));
    const res = await POST(new Request("http://x/api", { method: "POST", body: form }));
    return { status: res.status, text: JSON.stringify(sent.parts) };
  };
  it("edits the picture as it is and says only what to change", async () => {
    const r = await ask({ fix: "longer hair", now: pic("now.jpg", "NOWPIC") });
    expect(r.status).toBe(200);
    expect(r.text).toContain(b64("NOWPIC"));
    expect(r.text).toContain('Change ONLY this: \\"longer hair\\"');
  });
  it("ignores the picture when nothing is asked", async () => {
    expect((await ask({ now: pic("now.jpg", "NOWPIC") })).text).not.toContain(b64("NOWPIC"));
  });
});

describe("a video that starts from the user's own picture", () => {
  const open = async (pass?: string) => {
    sent.charged = [];
    sent.parts = [];
    const form = new FormData();
    form.set("open", "1");
    if (pass) form.set("pass", pass);
    const res = await POST(new Request("http://x/api", { method: "POST", body: form }));
    return { status: res.status, json: await res.json() };
  };
  it("is paid for once, makes no picture and gives a receipt", async () => {
    expect(await open()).toEqual({ status: 200, json: { pass: "p" } });
    expect(sent.charged).toEqual([3]);
    expect(sent.parts).toEqual([]);
    expect((await open("p")).json).toEqual({ pass: "p" });
    expect(sent.charged).toEqual([]);
  });
});
