import { describe, expect, it } from "vitest";
import { scaleLine } from "../lib/brief";
import { checkScale } from "../lib/scale-check";

describe("scaleLine", () => {
  it("describes a 65 mm earring as reaching the jawline", () => {
    expect(scaleLine({ lengthMm: 65, widthMm: 30 })).toContain("reaches the jawline");
  });
  it("describes a 10 mm earring as a stud", () => {
    expect(scaleLine({ lengthMm: 10, widthMm: 10 })).toContain("stud");
  });
});

describe("checkScale", () => {
  it("passes when the earring-to-ear ratio matches the real size", () => {
    // 60 mm earring on a 60 mm ear: equal heights.
    const r = checkScale([100, 0, 300, 10], [100, 0, 300, 10], 60);
    expect(r).toMatchObject({ errorPct: 0, flagged: false });
  });
  it("flags a shot where the earring is drawn twice as long", () => {
    const r = checkScale([100, 0, 500, 10], [100, 0, 300, 10], 60);
    expect(r?.flagged).toBe(true);
    expect(r?.errorPct).toBe(100);
  });
  it("returns null for an empty box", () => {
    expect(checkScale([0, 0, 0, 0], [100, 0, 300, 10], 60)).toBeNull();
  });
});
