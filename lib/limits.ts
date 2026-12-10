import { currentUserIsOwner } from "./credits";

/**
 * Best-effort usage limits until accounts and credits exist (M4/M5).
 * Counts live in each server instance's memory, so they reset when Vercel starts a new one:
 * this stops a runaway loop or a stranger hammering the link, not a determined abuser.
 * Real per-account limits move to Supabase with sign-in.
 */

type Rule = { perIp: number; total: number; windowMs: number };

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

export const LIMITS = {
  brief: { perIp: 30, total: 200, windowMs: DAY },
  shots: { perIp: 8, total: 40, windowMs: DAY }, // one generate call = 1 to 4 photos
  video: { perIp: 6, total: 40, windowMs: DAY },
  stills: { perIp: 60, total: 400, windowMs: DAY }, // one per shot, redos included

  light: { perIp: 60, total: 400, windowMs: DAY }, // revise, check, product link
} satisfies Record<string, Rule>;

const hits = new Map<string, number[]>();

function recent(key: string, windowMs: number, now: number): number[] {
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  hits.set(key, list);
  return list;
}

function clientIp(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}

/** Returns a 429 response when over the limit, or null and records the hit. */
export function checkLimit(request: Request, name: keyof typeof LIMITS): Response | null {
  const rule: Rule = LIMITS[name];
  const now = Date.now();
  const ipKey = `${name}:${clientIp(request)}`;
  const totalKey = `${name}:*`;
  const mine = recent(ipKey, rule.windowMs, now);
  const all = recent(totalKey, rule.windowMs, now);
  if (mine.length >= rule.perIp || all.length >= rule.total) {
    return Response.json(
      { error: "You've reached today's limit for this. Please try again tomorrow." },
      { status: 429 },
    );
  }
  mine.push(now);
  all.push(now);
  return null;
}

/** Like checkLimit, but owners are never limited. */
export async function checkLimitUnlessOwner(request: Request, name: keyof typeof LIMITS): Promise<Response | null> {
  if (await currentUserIsOwner().catch(() => false)) return null;
  return checkLimit(request, name);
}
