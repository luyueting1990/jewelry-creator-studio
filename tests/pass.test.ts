import { describe, expect, it } from "vitest";
import { checkFramePass, checkShootPass, checkVideoPass, framePass, hashImage, shootPass, videoPass } from "../lib/pass";

describe("passes", () => {
  it("accepts its own shoot pass and rejects another user's", () => {
    const p = shootPass("u1");
    expect(checkShootPass("u1", p)).toBe(true);
    expect(checkShootPass("u2", p)).toBe(false);
    expect(checkShootPass("u1", null)).toBe(false);
  });
  it("keeps photo and video receipts apart, and expires video receipts after a day", () => {
    expect(checkVideoPass("u1", videoPass("u1"))).toBe(true);
    expect(checkVideoPass("u2", videoPass("u1"))).toBe(false);
    expect(checkVideoPass("u1", shootPass("u1"))).toBe(false);
    expect(checkShootPass("u1", videoPass("u1"))).toBe(false);
    expect(checkVideoPass("u1", videoPass("u1", Date.now() - 25 * 3600_000))).toBe(false);
  });

  it("expires shoot passes after a day", () => {
    expect(checkShootPass("u1", shootPass("u1", Date.now() - 25 * 3600_000))).toBe(false);
  });
  it("binds frame passes to the exact image", () => {
    const h = hashImage("data:image/png;base64,AAAA");
    const p = framePass("u1", h);
    expect(checkFramePass("u1", h, p)).toBe(true);
    expect(checkFramePass("u1", hashImage("data:image/png;base64,BBBB"), p)).toBe(false);
  });
});
