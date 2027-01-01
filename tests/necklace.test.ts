import { describe, expect, it } from "vitest";
import { lengthFrom, lengthInWords, lengthLine, onThisBody } from "../lib/necklace";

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

describe("the same length on another body", () => {
  const photo = { lowest: 636, collarbones: 65, armpits: 350, bust: 490, waist: 830, trunk: [45, 960] };
  it("stays where it is when the picture is framed like the photo", () => {
    const p = onThisBody(photo, { ...photo, lowest: 400 });
    expect(p?.low).toBeCloseTo(0.636, 2);
    expect(p?.scale).toBeCloseTo(1, 2);
  });
  it("moves down the body when the AI stepped back to show a face", () => {
    const p = onThisBody(photo, { lowest: 637, collarbones: 300, armpits: 610, bust: 690, waist: 840, trunk: [100, 915] });
    expect(p?.low).toBeGreaterThan(0.72); // below the bust again, not on it
    expect(p?.low).toBeLessThan(0.79);
    expect(p?.scale).toBeCloseTo(0.89, 1);
  });
  it("says nothing when the two can't be compared", () => {
    for (const now of [null, {}, { collarbones: 300 }, { collarbones: 600, armpits: 300 }]) expect(onThisBody(photo, now)).toBeNull();
    expect(onThisBody({ ...photo, lowest: null }, photo)).toBeNull();
  });
});
