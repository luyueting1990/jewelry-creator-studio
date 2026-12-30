import { describe, expect, it } from "vitest";
import { MAX_MOTION, plainMotion, readMotions } from "../lib/motion-prompt";

describe("readMotions", () => {
  it("keeps one movement per shot, in order", () => {
    expect(readMotions({ motions: ["The hand lifts the rose up.", "She laughs and turns."] }, ["a", "b"])).toEqual(["The hand lifts the rose up.", "She laughs and turns."]);
  });
  it("falls back to the shot when a movement is missing, empty or not text", () => {
    const r = readMotions({ motions: ["", 7] }, ["Hard cut: she flips her hair", "a close-up of the ring.", "she walks past"]);
    expect(r).toHaveLength(3);
    expect(r[0]).toBe("She flips her hair. Natural, continuous movement at normal speed.");
    expect(r[1]).toBe("A close-up of the ring. Natural, continuous movement at normal speed.");
  });
  it("survives a reply in the wrong shape", () => {
    expect(readMotions("nope", ["she smiles"])).toEqual([plainMotion("she smiles")]);
    expect(readMotions(null, ["she smiles"])).toHaveLength(1);
  });
  it("never returns more than the clip route accepts", () => {
    expect(readMotions({ motions: ["x".repeat(5000)] }, ["a"])[0]).toHaveLength(MAX_MOTION);
    expect(plainMotion("y".repeat(5000)).length).toBeLessThanOrEqual(MAX_MOTION);
  });
});
