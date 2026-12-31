import { describe, expect, it } from "vitest";
import { findChange, showsJewelry } from "@/lib/change";
import { namedParts, withoutPart } from "@/lib/which-part";

describe("transformations are only made when the prompt asks", () => {
  it.each([
    ["The rose turns into the earring in her fingers", "The rose", "the earring"],
    ["Hard cut: she laughs, and the real rose slowly transforms into my rose earring, still in the hand.", "the real rose", "my rose earring"],
    ["A hand holds a seashell. It becomes the ring.", "the seashell", "the ring"],
    ["The coffee cup morphs to a gold bracelet on the table", "The coffee cup", "a gold bracelet"],
    ["Close-up: the earring is transformed into a butterfly and flies away", "the earring", "a butterfly"],
    ["A hand holds @rose that turns into the earring", "rose", "the earring"],
  ])("finds it in %s", (text, from, to) => {
    const c = findChange(text)!;
    expect(c.from.toLowerCase()).toContain(from.toLowerCase());
    expect(c.to).toBe(to);
  });

  it.each([
    "She turns to the camera and smiles",
    "She turns into the sunlight",
    "The model changes into a red dress",
    "The light becomes warmer",
    "A hand holds the earring up to the lens",
    "Hard cut: she is already there, wearing the earring",
    "The rose never turns into anything else",
    "The rose stays a rose and does not turn into the earring",
    "The camera turns into a side street",
    "She becomes shy and looks away",
  ])("leaves this alone: %s", (text) => expect(findChange(text)).toBeNull());

  it("knows when the jewelry is there", () => {
    const rose = { from: "a rose", to: "the earring" };
    expect([showsJewelry(rose, "before"), showsJewelry(rose, "after")]).toEqual([false, true]);
    const fly = { from: "the earring", to: "a butterfly" };
    expect([showsJewelry(fly, "before"), showsJewelry(fly, "after")]).toEqual([true, false]);
    expect(showsJewelry({ from: "the day", to: "the night" }, "before")).toBe(true);
  });
});

describe("which part to revise", () => {
  const shots = [{ seconds: 0.65 }, { seconds: 2.35 }, { seconds: 3 }, { seconds: 2 }]; // cuts at 0.65, 3, 6; ends at 8
  it.each<[string, number[]]>([
    ["scene 2: the hand is too small", [1]],
    ["shots 1 and 3 are too dark", [0, 2]],
    ["the pic 3 and 4 is shaking", [2, 3]],
    ["scenes 2-4 look fake", [1, 2, 3]],
    ["the second scene is weird", [1]],
    ["at 4 seconds she blinks", [2]],
    ["from 3 to 7 seconds the light changes", [2, 3]],
    ["0:07 is blurry", [3]],
    ["the ending is boring", [3]],
    ["the beginning is too slow", [0]],
    ["change the whole video", [0, 1, 2, 3]],
    ["scene two and the last scene", [1, 3]],
    ["the rose looks fake", []],
    ["make it 2 seconds longer", []],
    ["scene 9 is bad", []],
  ])("%s", (text, parts) => expect(namedParts(text, shots)).toEqual(parts));
});

it.each([
  ["scene 3: she looks too stiff", "she looks too stiff"],
  ["In scene 2, the hand is too small", "the hand is too small"],
  ["the last scene - make her smile", "make her smile"],
  ["at 4s: the light jumps", "the light jumps"],
  ["the rose in scene 2 looks fake", "the rose in scene 2 looks fake"],
  ["scene 2", "scene 2"],
])("keeps only the change: %s", (note, rest) => expect(withoutPart(note)).toBe(rest));
