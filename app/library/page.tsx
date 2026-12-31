"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { deleteShoot, listShoots, type SavedShoot } from "@/lib/library";
import { supabaseBrowser } from "@/lib/supabase/client";

export default function Library() {
  const supabase = supabaseBrowser();
  const [shoots, setShoots] = useState<SavedShoot[] | null>(null);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  const paid = useSyncExternalStore(
    () => () => {},
    () => new URLSearchParams(window.location.search).get("paid") === "1",
    () => false,
  );

  const load = useCallback(async () => {
    try {
      setShoots(await listShoots());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load your shoots.");
    }
  }, []);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getUser().then(({ data }) => {
      setSignedIn(Boolean(data.user));
      if (data.user) void load();
    });
  }, [supabase, load]);

  /** Downloads a saved photo or Reel. On phones it opens the share sheet, so it can go straight to Photos. */
  async function download(url: string, name: string) {
    try {
      const blob = await fetch(url).then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.blob();
      });
      const file = new File([blob], name, { type: blob.type });
      if (window.matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file] });
          return;
        } catch (e) {
          if ((e as Error).name === "AbortError") return;
        }
      }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    } catch {
      setError("Couldn't download it. Refresh the page and try again.");
    }
  }

  async function remove(shoot: SavedShoot) {
    if (!window.confirm("Delete this shoot and its photos? This can't be undone.")) return;
    await deleteShoot(shoot);
    void load();
  }

  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-12 sm:px-6">
      <Link href="/" className="mb-4 inline-block text-sm underline">
        ← Back to the studio
      </Link>
      <div className="flex items-center justify-between">
        <h1 className="font-display text-3xl font-black">My shoots</h1>
        <Link href="/" className="rounded-full bg-black px-4 py-2 text-sm font-medium text-white">
          New shoot
        </Link>
      </div>

      {paid && (
        <p className="mt-6 rounded-lg border border-black/10 bg-nwb-mint/40 px-4 py-3 text-sm">
          Thanks! Your shoots are added. It can take a few seconds for the new balance to show.
        </p>
      )}
      {!supabase && <p className="mt-6 text-sm">Accounts aren&apos;t switched on yet.</p>}
      {signedIn === false && (
        <p className="mt-6 text-sm">
          <Link href="/login" className="underline">
            Sign in
          </Link>{" "}
          to see your saved shoots.
        </p>
      )}
      {signedIn !== false && supabase && shoots === null && !error && <p className="mt-6 text-sm text-stone-500">Loading your shoots…</p>}
      {error && <p className="mt-6 rounded-lg border border-stone-300 bg-stone-100 px-4 py-3 text-sm">{error}</p>}
      {shoots?.length === 0 && (
        <p className="mt-6 text-sm text-stone-600">No saved shoots yet. Photos and Reels you make while signed in are saved here automatically.</p>
      )}

      <div className="mt-8 space-y-8">
        {shoots?.map((s) => (
          <section key={s.id} className="rounded-2xl border border-black/10 p-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="font-display text-xl font-bold capitalize">
                  {s.piece_count > 1 ? `${s.piece_count} ${s.jewelry_type}s` : s.jewelry_type}
                </p>
                <p className="text-xs text-stone-500">
                  {new Date(s.created_at).toLocaleString()} · {s.brief.mood}
                </p>
              </div>
              <button type="button" onClick={() => remove(s)} className="text-xs text-stone-500 underline hover:text-black">
                Delete
              </button>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {s.shots.map((x) =>
                x.url && x.path.endsWith(".mp4") ? (
                  <div key={x.id}>
                    <video src={x.url} controls loop playsInline className="aspect-[9/16] w-full rounded-lg bg-black object-cover" />
                    <span className="mt-1 block text-xs text-stone-500">Reel{x.revision ? ` · ${x.revision}` : ""}</span>
                    <button type="button" onClick={() => download(x.url!, `never-post-boring-reel-${s.id.slice(0, 6)}.mp4`)} className="mt-1 rounded-full bg-black px-3 py-1 text-xs font-medium text-white">
                      Download
                    </button>
                  </div>
                ) : x.url ? (
                  <a key={x.id} href={x.url} target="_blank" rel="noreferrer" className="block">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={x.url} alt={`Shot ${x.slot + 1}, version ${x.version}`} className="aspect-[4/5] w-full rounded-lg object-cover" />
                    <span className="mt-1 block text-xs text-stone-500">
                      {x.revision?.startsWith("Scene ") ? `${x.revision}${x.version > 1 ? ` · v${x.version}` : ""}` : s.shots.some((y) => y.path.endsWith(".mp4")) ? `Still ${x.slot}` : `Shot ${x.slot + 1} · v${x.version}`}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        void download(x.url!, `never-post-boring-${s.id.slice(0, 6)}-${x.slot + 1}-v${x.version}.${x.path.split(".").pop()}`);
                      }}
                      className="mt-1 text-xs underline"
                    >
                      Download
                    </button>
                  </a>
                ) : null,
              )}
            </div>
          </section>
        ))}
      </div>
    </main>
  );
}
