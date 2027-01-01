import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TEXT_MODEL, VIDEO_MODEL, askBoth } from "../lib/gemini";

/** Each reader answers after some time, or fails. */
const readers = (strong: [number, unknown], quick: [number, unknown], sent: object[] = []) =>
  vi.stubGlobal("fetch", async (u: string, init: RequestInit) => {
    const [ms, answer] = u.includes(VIDEO_MODEL) ? strong : quick;
    expect(u.includes(VIDEO_MODEL) || u.includes(TEXT_MODEL)).toBe(true);
    sent.push(JSON.parse(String(init.body)).generationConfig);
    await new Promise((r) => setTimeout(r, ms));
    if (answer instanceof Error) return new Response(JSON.stringify({ error: { message: answer.message } }), { status: 503 });
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] }));
  });
const who = (a: unknown) => (a as { who?: string } | null)?.who ?? null;

describe("asking two readers", () => {
  beforeEach(() => vi.stubEnv("GEMINI_API_KEY", "test"));
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it("takes the strong one when it is there in time", async () => {
    const sent: object[] = [];
    readers([40, { who: "strong" }], [5, { who: "quick" }], sent);
    expect((await askBoth([{ text: "?" }], who, 200, 400)).value).toBe("strong");
    expect(sent[0]).toMatchObject({ thinkingConfig: { thinkingLevel: "low" } });
  });
  it("takes the quick one when the strong one is slow, broken or makes no sense", async () => {
    readers([2000, { who: "strong" }], [5, { who: "quick" }]);
    expect((await askBoth([{ text: "?" }], who, 60, 200)).value).toBe("quick");
    readers([5, new Error("overloaded")], [30, { who: "quick" }]);
    expect((await askBoth([{ text: "?" }], who, 200, 400)).value).toBe("quick");
    readers([5, { what: 1 }], [30, { who: "quick" }]);
    const r = await askBoth([{ text: "?" }], who, 200, 400);
    expect(r.value).toBe("quick");
    expect(r.why).toContain("unclear");
  });
  it("waits for the strong one's late answer when the quick one failed, and gives up in time", async () => {
    readers([120, { who: "strong" }], [5, new Error("busy")]);
    expect((await askBoth([{ text: "?" }], who, 50, 400)).value).toBe("strong");
    readers([3000, { who: "strong" }], [3000, { who: "quick" }]);
    const t = Date.now();
    expect((await askBoth([{ text: "?" }], who, 50, 120)).value).toBeNull();
    expect(Date.now() - t).toBeLessThan(600);
  });
});
