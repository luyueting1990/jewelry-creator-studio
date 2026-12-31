import { beforeEach, describe, expect, it, vi } from "vitest";
import { changeQuestion, drawFrom, plainChanges, readChanges } from "@/lib/change-pictures";

const ai = vi.hoisted(() => ({ answer: {} as unknown, user: "u1" as string | null }));
vi.mock("@/lib/gemini", () => ({ hasGeminiKey: () => true, generateJson: async () => { if (ai.answer instanceof Error) throw ai.answer; return ai.answer; } }));
vi.mock("@/lib/credits", () => ({ currentUserId: async () => ai.user }));
import { POST } from "../app/api/video/change-pictures/route";

const scenes = [
  "A sunny street. Nobody is there. The hand of the person filming holds up @bag, a big bag with long straps.",
  "Hard cut: same frame as shot 1. The model is already there. The hand of the person filming holds @bag, a big bag with long straps. The bag turns into the necklace. The hand leaves.",
  "Hard cut: close-up of her neck. She is wearing the necklace.",
];
const small = [scenes[0], scenes[1]].map((s) => s.replace("a big bag with long straps", "a small bag, no bigger than the hand, with short straps"));
const answer = { scenes: [{ scene: 2, text: small[1], start: true, halfway: true, end: false }, { scene: 1, text: small[0], start: true }] };

describe("one sentence changes the right pictures", () => {
  it("changes every scene the thing is in and only the pictures that show it", () => {
    const got = readChanges(answer, "smaller bag", scenes);
    expect(got.map((c) => [c.i, c.start, c.halfway, c.end])).toEqual([[0, true, false, false], [1, true, true, false]]);
    expect(got.map((c) => c.prompt)).toEqual(small);
  });
  it("draws the empty scene from the one with the model, so the two still match at the cut", () => {
    expect([...drawFrom(readChanges(answer, "smaller bag", scenes), scenes)]).toEqual([[0, 1], [1, -1]]);
    // only one of the two changes: it is changed by itself
    expect([...drawFrom(readChanges({ scenes: [answer.scenes[1]] }, "x", scenes), scenes)]).toEqual([[0, -1]]);
  });
  it("makes the halfway picture again whenever its first picture changes", () => {
    expect(readChanges({ scenes: [{ scene: 2, text: small[1], start: true }] }, "smaller bag", scenes)[0]).toMatchObject({ start: true, halfway: true, end: false });
    expect(readChanges({ scenes: [{ scene: 2, text: scenes[1], end: true }] }, "the necklace is too big", scenes)[0]).toMatchObject({ start: false, halfway: false, end: true });
  });
  it("keeps the old text with the user's words when the AI loses something the pictures need", () => {
    for (const text of ["A small bag.", small[1].replace("@bag", "bag"), small[1].replace("same frame as shot 1", "a street"), small[1].replace("turns into", "next to"), "x".repeat(700)])
      expect(readChanges({ scenes: [{ scene: 2, text, start: true }] }, "scene 2: smaller bag", scenes)[0].prompt).toBe(`${scenes[1]} Smaller bag.`);
    expect(readChanges({ scenes: [{ scene: 1, text: small[0].replace("Nobody is there", "The model smiles"), start: true }] }, "smaller bag", scenes)[0].prompt).toBe(`${scenes[0]} Smaller bag.`);
  });
  it("lets a person come in when the user asks for one", () => {
    const text = scenes[0].replace("Nobody is there", "The model smiles");
    expect(readChanges({ scenes: [{ scene: 1, text, start: true }] }, "put the model in scene 1", scenes)[0].prompt).toBe(text);
  });
  it("ignores scenes that don't exist, repeats and nonsense", () => {
    expect(readChanges({ scenes: [{ scene: 9, text: "x" }, answer.scenes[1], answer.scenes[1]] }, "smaller bag", scenes)).toHaveLength(1);
    expect(readChanges({ scenes: "no" }, "smaller bag", scenes)).toEqual([]);
  });
  it("tells the AI which scenes have more pictures", () => {
    const q = changeQuestion("smaller bag", scenes);
    expect(q).toContain("Scene 2 (start, halfway and end picture)");
    expect(q).toContain("Scene 3 (start picture)");
  });
});

describe("the route", () => {
  const shots = scenes.map((prompt) => ({ prompt, seconds: 2 }));
  const ask = (note: string) => POST(new Request("http://x", { method: "POST", body: JSON.stringify({ note, shots }) }));
  beforeEach(() => { ai.answer = answer; ai.user = "u1"; });
  it("answers with the new texts", async () => {
    const res = await ask("smaller bag");
    expect(res.status).toBe(200);
    expect((await res.json()).changes).toHaveLength(2);
  });
  it("still works when the AI is busy and the user names the scene", async () => {
    ai.answer = new Error("busy");
    expect((await (await ask("scene 3: brighter light")).json()).changes).toEqual([{ i: 2, prompt: `${scenes[2]} Brighter light.`, start: true, halfway: false, end: false }]);
    expect((await ask("brighter light")).status).toBe(503);
    expect(plainChanges("brighter", shots)).toEqual([]);
  });
  it("needs words and an account", async () => {
    expect((await ask("  ")).status).toBe(400);
    ai.user = null;
    expect((await ask("smaller bag")).status).toBe(401);
  });
});
