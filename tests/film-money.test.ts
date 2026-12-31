import { beforeEach, describe, expect, it, vi } from "vitest";

/** A stand-in for the credits database, with the same rules as supabase/migrations/004_credits.sql. */
const db = vi.hoisted(() => ({ balance: 0, sessions: new Set<string>(), log: [] as string[], email: "shop@x.com", film: "done" as string, sent: [] as { prompt: string; images: string[]; seconds: number }[], fail: false, serious: true }));
vi.mock("@/lib/limits", () => ({ checkLimit: () => null, checkLimitUnlessOwner: async () => null }));
vi.mock("@/lib/supabase/config", () => ({ hasSupabase: true }));
vi.mock("@/lib/supabase/server", () => ({ supabaseServer: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1", email: db.email } } }) } }) }));
vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: () => ({
    rpc: async (fn: string, a: { n: number; why: string; session?: string | null }) => {
      if (fn === "spend_credits") {
        if (db.balance < a.n) return { error: { message: "not_enough_credits" } };
        db.balance -= a.n;
      } else {
        if (a.session && db.sessions.has(a.session)) return { error: null };
        if (a.session) db.sessions.add(a.session);
        db.balance += a.n;
      }
      db.log.push(a.why);
      return { error: null };
    },
  }),
}));
let n = 0;
vi.mock("@/lib/fal", () => ({
  hasFalKey: () => true,
  submitFilm: async (prompt: string, images: string[], seconds: number) => {
    if (db.fail) throw new Error("no");
    db.sent.push({ prompt, images, seconds });
    return `film-job0000${++n}`;
  },
  videoStatus: async () => (db.film === "done" ? { status: "done", url: "http://film" } : { status: db.film }),
}));
vi.mock("@/lib/gemini", async (real) => ({
  ...(await real<typeof import("@/lib/gemini")>()),
  hasGeminiKey: () => true,
  generateJson: async () => ({ problems: [{ shot: 1, what: "w", fix: "f", serious: db.serious }] }),
}));
vi.stubGlobal("fetch", async () => new Response("film"));

import { POST as film } from "../app/api/video/film/route";
import { POST as check } from "../app/api/video/check-film/route";
import { POST as refund } from "../app/api/video/refund/route";
import { shootPass, videoPass } from "@/lib/pass";
import { refilmShoots } from "@/lib/packs";

const pic = "data:image/jpeg;base64,AAAA";
const shots = [{ prompt: "She laughs", motion: "", seconds: 2 }];
const call = async (route: (r: Request) => Promise<Response>, body: object) => {
  const res = await route(new Request("http://x", { method: "POST", body: JSON.stringify(body) }));
  return { status: res.status, ...(await res.json()) };
};
const pass = videoPass("u1");
const base = { stills: [pic], products: [], shots, types: ["earring"], pass };

describe("what filming costs", () => {
  beforeEach(() => Object.assign(db, { balance: 10, sessions: new Set(), log: [], email: "shop@x.com", film: "done", sent: [], fail: false, serious: true }));

  it("costs 1 shoot a scene, and never more than a new video", () => {
    expect([1, 2, 3, 5].map((n) => refilmShoots(n))).toEqual([1, 2, 3, 3]);
    expect(refilmShoots(1, true)).toBe(3); // a video with one scene is still a whole video
  });

  it("includes the first film of a video, once", async () => {
    expect((await call(film, base)).status).toBe(200);
    expect(db.balance).toBe(10);
    await call(film, base); // the same receipt again: a new film is a paid one
    expect(db.balance).toBe(7);
  });

  it("does not take a photo shoot's receipt for a video", async () => {
    expect((await call(film, { ...base, pass: shootPass("u1") })).status).toBe(403);
    expect(db.sent).toHaveLength(0);
    expect(db.balance).toBe(10);
  });

  it("charges every revision: 1 for a scene, 2 for two, 3 for the whole video, and stops when there aren't enough", async () => {
    await call(film, base);
    await call(film, { ...base, revise: true, part: true });
    expect(db.balance).toBe(9);
    await call(film, { ...base, revise: true, part: true, shots: [...shots, ...shots], stills: [pic, pic] });
    expect(db.balance).toBe(7);
    await call(film, { ...base, revise: true });
    expect(db.balance).toBe(4);
    db.balance = 2;
    const out = await call(film, { ...base, revise: true });
    expect(out.status).toBe(402);
    expect(out.error).toMatch(/enough shoots: this needs 3/);
    expect(db.balance).toBe(2);
    expect(db.sent).toHaveLength(4); // nothing was filmed without shoots to pay for it
  });

  it("only gives the scene price when the request says it is a part", async () => {
    await call(film, base);
    await call(film, { ...base, part: true }); // no revision: a new film of the whole video
    expect(db.balance).toBe(7);
  });

  it("pays for its own second try, but only one", async () => {
    const one = await call(film, base);
    const found = await call(check, { id: one.id, ticket: one.ticket, products: [], shots, types: ["earring"] });
    expect(found.retry).toBeTruthy();
    const two = await call(film, { ...base, part: true, retry: { id: one.id, pass: found.retry } });
    expect(db.balance).toBe(10);
    const again = await call(check, { id: two.id, ticket: two.ticket, products: [], shots, types: ["earring"] });
    expect(again.retry).toBeUndefined();
    await call(film, { ...base, part: true, retry: { id: one.id, pass: found.retry } }); // used already
    expect(db.balance).toBe(9);
    await call(film, { ...base, retry: { id: "film-other000", pass: found.retry } }); // for another film
    expect(db.balance).toBe(6);
  });

  it("gives nothing back for a second try that was on the app", async () => {
    const one = await call(film, base);
    const { retry } = await call(check, { id: one.id, ticket: one.ticket, products: [], shots, types: ["earring"] });
    const two = await call(film, { ...base, retry: { id: one.id, pass: retry } });
    db.film = "failed";
    expect((await call(refund, { id: two.id, ticket: two.ticket })).refunded).toBe(false);
    expect(db.balance).toBe(10);
  });

  it("gives no free try when the check is happy", async () => {
    db.serious = false;
    const one = await call(film, base);
    expect((await call(check, { id: one.id, ticket: one.ticket, products: [], shots, types: ["earring"] })).retry).toBeUndefined();
  });

  it("gives the shoot back when a revision never came out, once, and only when it really failed", async () => {
    const whole = await call(film, { ...base, revise: true });
    const r = await call(film, { ...base, revise: true, part: true });
    expect(db.balance).toBe(6);
    expect((await call(refund, { id: r.id, ticket: r.ticket })).refunded).toBe(false);
    db.film = "failed";
    expect((await call(refund, { id: r.id, ticket: r.ticket.replace(".1.", ".3.") })).status).toBe(403); // the amount can't be changed
    await call(refund, { id: r.id, ticket: r.ticket });
    await call(refund, { id: r.id, ticket: r.ticket });
    expect(db.balance).toBe(7);
    await call(refund, { id: whole.id, ticket: whole.ticket });
    expect(db.balance).toBe(10);
    expect((await call(refund, { id: "film-job99999", ticket: r.ticket })).status).toBe(403);
  });

  it("gives the shoot back at once when filming can't start", async () => {
    db.fail = true;
    expect((await call(film, { ...base, revise: true })).status).toBe(502);
    expect(db.balance).toBe(10);
  });

  it("never charges the owner", async () => {
    vi.stubEnv("OWNER_EMAILS", "me@x.com");
    db.email = "me@x.com";
    await call(film, { ...base, revise: true });
    expect(db.balance).toBe(10);
    expect(db.log).toEqual([]);
    vi.unstubAllEnvs();
  });

  it("wants three pictures for a scene with a transformation, and one for any other", async () => {
    const rose = [{ prompt: "The rose turns into the earring", motion: "", seconds: 2 }, ...shots];
    expect((await call(film, { ...base, shots: rose, stills: [pic, pic] })).status).toBe(400);
    expect((await call(film, { ...base, shots: rose, stills: [pic, pic, pic, pic], match: pic })).status).toBe(200);
    expect(db.sent[0].images).toHaveLength(5);
  });
});
