import { describe, expect, it } from "vitest";
import { frameFrom, framePartner, namesJewelry, nobodyIn } from "@/lib/who";

describe("who is in a scene", () => {
  it("sees when only a hand is shown", () => {
    for (const t of [
      "A hand holds one real dark red rose close to the camera on an empty, sunny cobblestone street corner.",
      "POV shot of a hand holding the ring against a cobblestone street corner.",
      "Another person's hand holds the earring up to the camera.",
      "The off-camera hand holds the necklace. The model is not there yet.",
      "Someone’s hand lifts the bracelet, no person in the picture.",
      "No people, the earring lies on a marble table.",
      "Nobody is there yet. The arm of whoever films holds the earring at the height where her ear will be.",
      "Wide shot, no one in the picture, a hand holds up the ring.",
    ]) expect(nobodyIn(t), t).toBe(true);
  });
  it("keeps the person when the scene has one", () => {
    for (const t of [
      "Hard cut: same frame as shot 1, same hand. The model is already standing there with the rose right next to her ear.",
      "Someone's hand brushes the rose on her cheek.",
      "She holds the earring in her hand and laughs.",
      "Close-up on her ear, wearing the earring.",
      "Close-up of the earring catching the light.", // the app decides, as before
      "The hand lets go and the earring hangs from her ear.",
      "A woman's face, her hand on her neck, no other people around.",
      "She stands still and nobody else moves.",
    ]) expect(nobodyIn(t), t).toBe(false);
  });
  it("sees whether the jewelry is named", () => {
    expect(namesJewelry("A hand holds a red rose")).toBe(false);
    expect(namesJewelry("A hand holds the earring")).toBe(true);
  });
});

describe("scenes that share a frame", () => {
  const four = ["A hand holds a rose.", "Same frame as shot 1, she is already there.", "Same frame as shot 2. The rose turns into the earring.", "Close-up on her ear."];
  it("draws the first scene from the one that is made first, when that one copies it", () => {
    expect(four.map((_, j) => frameFrom(four, j, 1))).toEqual([1, -1, 1, -1]);
    expect(four.map((_, j) => frameFrom(four, j, 0))).toEqual([-1, 0, 1, -1]);
  });
  it("finds the other half of a pair for a picture made again", () => {
    expect(four.map((_, j) => framePartner(four, j))).toEqual([1, 0, 1, -1]);
  });
  it("takes the scene before when no number is given, and ignores numbers that don't exist", () => {
    expect(frameFrom(["A hand holds a ring.", "Hard cut, same framing: she is there."], 1, 0)).toBe(0);
    expect(frameFrom(["a", "same frame as shot 9"], 1, 0)).toBe(-1);
    expect(framePartner(["a", "b"], 0)).toBe(-1);
  });
});

describe("scenes that were deleted", () => {
  const six = [1, 3, 5].flatMap((n) => ["Hard cut: nobody is there.", `Hard cut: same frame as shot ${n}. The model is already there.`]);
  it("leave the other pairs together, whichever ones go", () => {
    for (const left of [[0, 1, 4, 5], [2, 3, 4, 5], [2, 3], [4, 5], [0, 1, 2, 3]]) {
      const texts = left.map((i) => six[i]);
      texts.forEach((_, j) => expect(framePartner(texts, j)).toBe(j % 2 ? j - 1 : j + 1));
    }
  });
});
