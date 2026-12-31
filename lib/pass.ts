import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Signed receipts so free follow-ups (regenerating a paid shoot, remaking a paid video)
 * can't be claimed without paying first. Stateless: an HMAC of the user and what was paid for.
 */
function secret(): string {
  return process.env.PASS_SECRET ?? process.env.SUPABASE_SECRET_KEY ?? process.env.GEMINI_API_KEY ?? "dev-only";
}

function sign(text: string): string {
  return createHmac("sha256", secret()).update(text).digest("base64url");
}

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function hashImage(dataUrl: string): string {
  return createHash("sha256").update(dataUrl).digest("base64url");
}

const DAY = 24 * 60 * 60 * 1000;

/** Receipt for a paid photo shoot: regenerations of it are free for 24 hours. */
export function shootPass(uid: string, now = Date.now()): string {
  return `${now}.${sign(`shoot:${uid}:${now}`)}`;
}

export function checkShootPass(uid: string, pass: string | null | undefined): boolean {
  if (!pass) return false;
  const [t, mac] = pass.split(".");
  const at = Number(t);
  if (!at || Date.now() - at > DAY || !mac) return false;
  return same(mac, sign(`shoot:${uid}:${at}`));
}

/** Receipt for a paid video: its pictures and its first filming are included for 24 hours. A photo shoot's receipt never works here. */
export function videoPass(uid: string, now = Date.now()): string {
  return `${now}.${sign(`video:${uid}:${now}`)}`;
}

export function checkVideoPass(uid: string, pass: string | null | undefined): boolean {
  if (!pass) return false;
  const [t, mac] = pass.split(".");
  const at = Number(t);
  if (!at || Date.now() - at > DAY || !mac) return false;
  return same(mac, sign(`video:${uid}:${at}`));
}

/** Receipt that the video for this exact frame is paid for: its first film is included. */
export function framePass(uid: string, imageHash: string): string {
  return sign(`frame:${uid}:${imageHash}`);
}

export function checkFramePass(uid: string, imageHash: string, pass: string | null | undefined): boolean {
  return Boolean(pass) && same(pass!, framePass(uid, imageHash));
}

/**
 * Receipt for one submitted film. "first" films get one free second try when the app's own check finds a problem;
 * "again" films (that second try) don't. `back` is how many shoots go back, once, if the film never comes out:
 * what was paid for it, or 0 when it was on the app.
 */
export type FilmKind = "first" | "again";
export function filmTicket(uid: string, filmId: string, kind: FilmKind, back: number): string {
  return `${kind}.${back}.${sign(`film:${kind}:${back}:${uid}:${filmId}`)}`;
}

export function checkFilmTicket(uid: string, filmId: string, ticket: string | null | undefined): { kind: FilmKind; back: number } | null {
  const m = /^(first|again)\.(\d)\./.exec(ticket ?? "");
  if (!m) return null;
  const [kind, back] = [m[1] as FilmKind, Number(m[2])];
  return same(ticket!, filmTicket(uid, filmId, kind, back)) ? { kind, back } : null;
}

/** Given by the check when it saw a serious problem: the next film of that video is on the app, once. */
export function retryPass(uid: string, filmId: string): string {
  return sign(`retry:${uid}:${filmId}`);
}

export function checkRetryPass(uid: string, filmId: string, pass: string | null | undefined): boolean {
  return Boolean(pass) && same(pass!, retryPass(uid, filmId));
}
