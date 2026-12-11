import { describe, expect, it } from "vitest";
import { parseReelPrompt } from "./reel-prompt";

describe("parseReelPrompt", () => {
  it("reads one shot per line with its timing", () => {
    const shots = parseReelPrompt("0–1.5s: A hand holds the earring up.\n1.5-3s: Hard cut: she appears wearing it.\n3 - 5 s: She flips her hair.\n5–8s: Ends on a close-up.");
    expect(shots.map((s) => s.seconds)).toEqual([1.5, 1.5, 2, 3]);
    expect(shots[1].prompt).toBe("Hard cut: she appears wearing it.");
  });
  it("joins untimed lines to the shot above and ignores bad timings", () => {
    const shots = parseReelPrompt("1. 0–2s: She turns.\nslowly, smiling\n3–2s: bad");
    expect(shots).toEqual([{ start: 0, seconds: 2, prompt: "She turns. slowly, smiling" }]);
  });
});
