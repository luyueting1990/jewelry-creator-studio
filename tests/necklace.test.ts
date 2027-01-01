import { describe, expect, it } from "vitest";
import { lengthFrom, lengthInWords, lengthLine } from "../lib/necklace";

const body = { collarbones: 70, armpits: 350, bust: 490, waist: 850 };

describe("how long a necklace is", () => {
  it.each([
    [90, "at the collarbones"],
    [250, "on the upper chest"],
    [420, "in the middle of the chest"],
    [560, "below the bust, closer to the bust"],
    [640, "below the bust, about halfway"],
    [800, "below the bust, just above the waist"],
    [900, "at the waist or lower"],
  ])("lowest point at %i: %s", (lowest, words) => expect(lengthInWords({ ...body, lowest })).toContain(words));

  it("works with the part of the body the photo shows", () => {
    expect(lengthInWords({ lowest: 640, collarbones: null, armpits: 350, bust: 490, waist: null, on: "the black dress." })).toBe("below the bust, lying on the black dress");
    expect(lengthInWords([{ lowest: 250, collarbones: 200, armpits: null, bust: null, waist: null, on: "bare skin" }])).toBe("");
    expect(lengthInWords({ lowest: 205, collarbones: 200, on: "bare skin" })).toBe("at the collarbones, lying on bare skin");
  });

  it("tells a choker from a collarbone chain", () => {
    expect(lengthInWords({ lowest: 150, collarbones: 300, armpits: 500 })).toBe("on the throat, above the collarbones");
    expect(lengthInWords({ lowest: 310, collarbones: 300, armpits: 500 })).toBe("at the collarbones");
  });

  it("says nothing when the heights make no sense", () => {
    for (const a of [null, {}, { lowest: null }, { lowest: 640 }, { ...body, lowest: 640, bust: 300 }, { ...body, lowest: 4000 }, "text"]) expect(lengthInWords(a)).toBe("");
    expect(lengthLine("")).toBe("");
  });

  it("is read back from the text the brand can correct", () => {
    expect(lengthFrom(`${lengthLine("below the bust, lying on the dress")} A gold snake chain.`)).toBe("its lowest point hangs below the bust, lying on the dress.");
    expect(lengthFrom("Length: 45.5 cm, ends at the collarbones. Gold.")).toBe("45.5 cm, ends at the collarbones.");
    expect(lengthFrom("A gold chain.")).toBe("");
  });
});
