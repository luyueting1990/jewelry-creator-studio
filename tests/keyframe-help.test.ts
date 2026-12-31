import { beforeEach, describe, expect, it, vi } from "vitest";

const sent = vi.hoisted(() => ({ parts: [] as unknown[], checks: [] as unknown[][] }));
vi.mock("@/lib/limits", () => ({ checkLimitUnlessOwner: async () => null }));
vi.mock("@/lib/credits", () => ({ chargeCredits: async () => null, currentUserId: async () => "u1", refundCredits: async () => {} }));
vi.mock("@/lib/pass", () => ({ checkShootPass: () => true, shootPass: () => "p" }));
vi.mock("@/lib/closeup", () => ({ closeUpFromWornPhoto: async () => { throw new Error("not in this test"); } }));
vi.mock("@/lib/gemini", async (real) => ({
  ...(await real<typeof import("@/lib/gemini")>()),
  hasGeminiKey: () => true,
  describePiece: async () => "a red rose earring",
  generateJson: async () => ({ index: -1 }),
  generateImage: async (parts: unknown[]) => { sent.parts = parts; return "data:image/png;base64,AAAA"; },
  checkJewelryMatch: async (...a: unknown[]) => { sent.checks.push(a); return { match: true, major: false, problems: "" }; },
}));

import { POST } from "../app/api/video/keyframe/route";

const pic = (name: string, body: string) => new File([body], name, { type: "image/jpeg" });
async function make(shot: string, helps: [string, string][]) {
  const form = new FormData();
  form.set("types", '["earring"]');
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
    const r = await make("A hand holds @rose on the street", [["rose", "ROSEPIC"], ["background", "BACKPIC"]]);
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
    expect(mid).toContain(b64("PRODUCT"));
    expect(mid).toContain(b64("STARTPIC"));
    expect(sent.checks).toHaveLength(0);
    const end = await at(rose, "after");
    expect(end).toContain("CHANGE IS FINISHED");
    expect(sent.checks).toHaveLength(1);
  });
  it("never happens when the scene doesn't say so", async () => {
    expect(await at("A hand holds the earring", "middle")).not.toMatch(/HALFWAY|THE CHANGE/);
  });
});
