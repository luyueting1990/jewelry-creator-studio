"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { dollars, PACKS, VIDEO_SHOOTS, type PackId } from "@/lib/packs";
import { supabaseBrowser } from "@/lib/supabase/client";

type CreditEvent = { id: string; delta: number; reason: string; created_at: string; stripe_session: string | null };

const REASON: Record<string, string> = {
  shoot: "Shoot (4 photos)",
  video: "Video",
  "shoot failed": "Refund: shoot failed",
  "video failed": "Refund: video failed",
  film: "Video filmed",
  "film included": "Filming included with your video",
  revision: "Video revision",
  "film failed": "Refund: filming failed",
  "keyframe failed": "Refund: pictures failed",
};

/** The film that comes with a video is booked as a plus and a minus: together they are nothing, so neither is shown. */
function withoutPairs(events: CreditEvent[]): CreditEvent[] {
  const hide = new Set<string>();
  for (const e of events.filter((x) => x.reason === "film included")) {
    const film = events.find((x) => x.reason === "film" && x.delta === -e.delta && !hide.has(x.id));
    if (film) [e.id, film.id].forEach((id) => hide.add(id));
  }
  return events.filter((e) => !hide.has(e.id));
}

export default function Account() {
  const supabase = supabaseBrowser();
  const [email, setEmail] = useState<string | null | undefined>(undefined);
  const [balance, setBalance] = useState<number | null>(null);
  const [events, setEvents] = useState<CreditEvent[]>([]);
  const [buying, setBuying] = useState<PackId | null>(null);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getUser().then(async ({ data }) => {
      setEmail(data.user?.email ?? null);
      if (!data.user) return;
      const [credits, history] = await Promise.all([
        fetch("/api/credits").then((r) => r.json()),
        supabase
          .from("credit_events")
          .select("id, delta, reason, created_at, stripe_session")
          .order("created_at", { ascending: false })
          .limit(50),
      ]);
      setBalance(credits.balance);
      setEvents((history.data ?? []) as CreditEvent[]);
    });
  }, [supabase]);

  async function buy(pack: PackId) {
    setBuying(pack);
    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pack }),
      });
      const json = await res.json();
      if (json.url) window.location.href = json.url;
      else alert(json.error ?? "Couldn't open checkout.");
    } finally {
      setBuying(null);
    }
  }

  if (email === null) {
    return (
      <main className="mx-auto w-full max-w-2xl px-4 py-12 sm:px-6">
        <h1 className="font-display text-3xl font-black">My account</h1>
        <p className="mt-4 text-sm">
          <Link href="/login" className="underline">
            Sign in
          </Link>{" "}
          to see your account.
        </p>
      </main>
    );
  }

  const purchases = events.filter((e) => e.reason === "purchase");

  return (
    <main className="mx-auto w-full max-w-2xl space-y-6 px-4 py-12 sm:px-6">
      <Link href="/" className="inline-block text-sm underline">
        ← Back to the studio
      </Link>
      <h1 className="font-display text-3xl font-black">My account</h1>

      <section className="rounded-2xl border border-black/10 p-5">
        <h2 className="font-display text-xl font-bold">Profile</h2>
        <p className="mt-3 text-sm">
          <span className="text-stone-500">Email</span>
          <br />
          {email ?? "…"}
        </p>
      </section>

      <section className="rounded-2xl border border-black/10 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-xl font-bold">Credit balance</h2>
        </div>
        <p className="mt-3 font-display text-4xl font-black">
          {balance ?? "–"} <span className="font-sans text-base font-normal text-stone-500">shoots left</span>
        </p>
        <p className="mt-1 text-xs text-stone-500">
          A photo shoot (up to 4 photos) is 1 shoot. A video is {VIDEO_SHOOTS} shoots. Filming a scene of it again is 1 shoot, or {VIDEO_SHOOTS} for the whole video. Regenerating a photo is included (3 times), and so is changing a video&apos;s colors.
        </p>
        <h3 id="buy" className="mt-5 text-sm font-semibold">Buy more shoots</h3>
        <div className="mt-2 grid gap-3 sm:grid-cols-3">
          {PACKS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => buy(p.id)}
              disabled={buying !== null}
              className="rounded-xl border border-black/15 p-4 text-left transition hover:border-black disabled:opacity-40"
            >
              <span className="block font-display text-2xl font-black">{p.credits}</span>
              <span className="block text-sm">shoots</span>
              <span className="mt-2 block font-semibold">{dollars(p.priceCents)}</span>
              <span className="block text-xs text-stone-500">
                {buying === p.id ? "Opening checkout…" : "note" in p ? p.note : `${dollars(p.priceCents / p.credits)} each`}
              </span>
            </button>
          ))}
        </div>
        <h3 className="mt-5 text-sm font-semibold">History</h3>
        {events.length === 0 ? (
          <p className="mt-2 text-sm text-stone-500">No activity yet. New accounts start with 3 free shoots.</p>
        ) : (
          <ul className="mt-2 divide-y divide-black/5 text-sm">
            {withoutPairs(events).map((e) => (
              <li key={e.id} className="flex justify-between gap-3 py-2">
                <span>
                  {e.reason === "purchase" ? `Bought ${e.delta} shoots` : (REASON[e.reason] ?? e.reason)}
                  <span className="block text-xs text-stone-500">{new Date(e.created_at).toLocaleString()}</span>
                </span>
                <span className={`font-semibold ${e.delta > 0 ? "text-green-700" : ""}`}>
                  {e.delta > 0 ? `+${e.delta}` : e.delta}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-black/10 p-5">
        <h2 className="font-display text-xl font-bold">Payments</h2>
        <p className="mt-2 text-sm text-stone-600">
          You pay on Stripe&apos;s secure checkout page each time you buy. Never Post Boring never sees or stores your
          card number, and there&apos;s no subscription to cancel.
        </p>
        <p className="mt-3 text-sm">
          {purchases.length === 0
            ? "No purchases yet."
            : `${purchases.length} ${purchases.length === 1 ? "purchase" : "purchases"} · ${dollars(
                purchases.reduce((sum, e) => sum + (PACKS.find((p) => p.credits === e.delta)?.priceCents ?? 0), 0),
              )} total. Stripe emails a receipt for each one.`}
        </p>
      </section>
    </main>
  );
}
