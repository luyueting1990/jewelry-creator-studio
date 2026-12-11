"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { shrinkVideo } from "@/lib/shrink-video";
import { exampleLinks, trendToStoryline, type Trend } from "@/lib/trends";

const LIB_KEY = "npb-trend-library";
type Saved = Trend & { id: string; source: string };

function readLibrary(): Saved[] {
  try {
    return JSON.parse(localStorage.getItem(LIB_KEY) ?? "[]") as Saved[];
  } catch {
    return [];
  }
}
let libVersion = 0;
const listeners = new Set<() => void>();
function writeLibrary(list: Saved[]) {
  try {
    localStorage.setItem(LIB_KEY, JSON.stringify(list.slice(0, 50)));
  } catch {}
  libVersion++;
  listeners.forEach((l) => l());
}

export default function TrendsPage() {
  const version = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => libVersion,
    () => -1,
  );
  const library = version < 0 ? [] : readLibrary();

  const [weekly, setWeekly] = useState<Trend[] | null>(null);
  const [sources, setSources] = useState<{ title: string; url: string }[]>([]);
  const [weeklyError, setWeeklyError] = useState("");
  const [link, setLink] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    fetch("/api/trends")
      .then((r) => r.json())
      .then((j) => {
        if (j.error) setWeeklyError(j.error);
        setWeekly(j.trends ?? []);
        setSources(j.sources ?? []);
      })
      .catch(() => setWeeklyError("Couldn't load this week's trends."));
  }, []);

  function use(t: Trend) {
    try {
      localStorage.setItem("npb-apply-trend", trendToStoryline(t));
      localStorage.setItem("npb-apply-trend-name", t.name);
    } catch {}
    // A full page load guarantees the studio starts fresh and picks the trend up (client navigation could reuse old state).
    window.location.assign("/?trend=1#studio");
  }

  function save(t: Trend, source: string) {
    if (library.some((s) => s.name === t.name)) return;
    writeLibrary([{ ...t, id: `${t.name}-${library.length}`, source }, ...library]);
  }

  async function analyse() {
    setBusy(true);
    setError("");
    setNote("");
    try {
      let body: { path?: string; link?: string } = { link: link.trim() || undefined };
      if (file) {
        const supabase = supabaseBrowser();
        const { data } = (await supabase?.auth.getUser()) ?? { data: { user: null } };
        if (!supabase || !data.user) throw new Error("Sign in to save trends.");
        // Big videos are shrunk here first, so any Reel can be added.
        const small = await shrinkVideo(file, (p) => setNote(`Shrinking your video so it uploads… ${Math.round(p * 100)}%`));
        setNote("");
        const path = `${data.user.id}/trends/${Date.now()}-${small.name.replace(/[^\w.-]/g, "_")}`;
        const up = await supabase.storage.from("shoots").upload(path, small, { contentType: small.type });
        if (up.error) throw new Error(up.error.message);
        body = { path };
      }
      const res = await fetch("/api/trend", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      if (json.note) setNote(json.note);
      writeLibrary([{ ...json.trend, id: `${Date.now()}`, source: file ? file.name : link.trim() }, ...readLibrary()]);
      setLink("");
      setFile(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-3xl space-y-8 px-4 py-6 sm:px-6">
      <div>
        <Link href="/" className="text-sm underline">
          ← Back to the studio
        </Link>
        <h1 className="mt-3 font-display text-3xl font-bold">Trends</h1>
        <p className="mt-2 text-sm text-stone-600">
          Ready-made Reel ideas. Tap <span className="font-medium">Make my version</span> and the Creative director films it with your
          jewelry.
        </p>
        <h2 className="mt-5 text-lg font-semibold">✨ This week&apos;s trends</h2>
        <p className="text-xs text-stone-500">Found by AI searching the web for what&apos;s trending on Reels and TikTok. It reads articles and posts about the trends, not the videos themselves. Refreshed twice a day.</p>
        {weekly === null && <p className="mt-4 text-sm text-stone-500">Finding this week&apos;s trends… (about 20 seconds)</p>}
        {weeklyError && <p className="mt-4 text-sm text-stone-600">{weeklyError}</p>}
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {weekly?.map((t) => (
            <TrendCard key={t.name} trend={t} onUse={() => use(t)} onSave={() => save(t, "This week's trends")} saved={library.some((s) => s.name === t.name)} />
          ))}
        </div>
        {sources.length > 0 && (
          <p className="mt-3 text-xs text-stone-500">
            Sources:{" "}
            {sources.map((s, i) => (
              <span key={s.url}>
                {i > 0 && ", "}
                <a href={s.url} target="_blank" rel="noreferrer" className="underline">
                  {s.title || "link"}
                </a>
              </span>
            ))}
          </p>
        )}
      </div>

      <section>
        <h2 className="text-lg font-semibold">My trend library</h2>
        <p className="text-xs text-stone-500">Save trends you like, or add a Reel you saw. Kept on this device.</p>
        <div className="mt-4 space-y-3 rounded-2xl border border-black/10 p-4">
          <p className="text-sm font-medium">Add a Reel</p>
          <p className="text-xs text-stone-500">Upload the saved video so the AI can watch every shot. A link usually shares only the cover image and caption.</p>
          {file ? (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-stone-300 bg-stone-50 px-4 py-3 text-sm">
              <span className="truncate">🎬 {file.name}</span>
              <button type="button" onClick={() => setFile(null)} className="shrink-0 text-xs underline">
                Remove
              </button>
            </div>
          ) : (
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-stone-300 px-4 py-5 text-sm font-medium transition hover:border-stone-500 hover:bg-stone-50">
              <span aria-hidden="true">＋</span> Upload the Reel video
              <input type="file" accept="video/*,image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="sr-only" />
            </label>
          )}
          <p className="text-center text-xs text-stone-400">or</p>
          <input
            type="url"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="Paste a Reel or TikTok link (look only)"
            className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-black"
          />
          <button
            type="button"
            onClick={analyse}
            disabled={busy || (!file && !link.trim())}
            className="rounded-full bg-black px-5 py-2 text-sm font-medium text-white disabled:opacity-40"
          >
            {busy ? "Studying it… (about 30 seconds)" : "Break it down"}
          </button>
          {error && <p className="text-sm text-stone-700">{error}</p>}
          {note && <p className="text-sm text-stone-600">{note}</p>}
        </div>
        {library.length === 0 ? (
          <p className="mt-4 text-sm text-stone-500">Nothing saved yet.</p>
        ) : (
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {library.map((t) => (
              <TrendCard key={t.id} trend={t} onUse={() => use(t)} onRemove={() => writeLibrary(library.filter((s) => s.id !== t.id))} />
            ))}
          </div>
        )}
      </section>
    </main>
  );
}

function TrendCard({
  trend: t,
  onUse,
  onSave,
  onRemove,
  saved,
}: {
  trend: Trend;
  onUse: () => void;
  onSave?: () => void;
  onRemove?: () => void;
  saved?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [examples, setExamples] = useState<{ id: string; title: string; channel: string; views: number; thumb: string; url: string }[] | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`/api/trends/examples?q=${encodeURIComponent(t.search || t.name)}`)
      .then((r) => r.json())
      .then((j) => live && setExamples(j.examples ?? []))
      .catch(() => live && setExamples([]));
    return () => {
      live = false;
    };
  }, [t.search, t.name]);
  return (
    <div className="flex flex-col rounded-2xl border border-black/10 bg-white p-4 text-sm">
      <p className="font-display text-lg font-bold">{t.name}</p>
      {t.why && <p className="mt-1 text-xs text-stone-500">{t.why}</p>}
      <p className="mt-2">
        <span className="font-medium">Hook:</span> {t.hook}
      </p>
      {t.seen && t.seen !== "video" && (
        <p className="mt-2 rounded-lg bg-amber-50 px-2 py-1 text-xs text-amber-800">
          {t.seen === "image" ? "Read from the cover image only: moves and pacing are guesses." : "Read from the caption only: the video wasn't seen."}
        </p>
      )}
      {t.hashtags && t.hashtags.length > 0 && t.hashtagSource && (
        <p className="mt-2 text-[11px] text-stone-500">{t.hashtagSource === "caption" ? "Hashtags from the post's caption" : "Suggested hashtags (the post's own weren't readable)"}</p>
      )}
      {t.hashtags && t.hashtags.length > 0 && (
        <p className="mt-2 flex flex-wrap gap-1.5">
          {t.hashtags.map((h) => {
            const tag = h.replace(/^#/, "").replace(/[^\w]/g, "");
            return (
              <a
                key={tag}
                href={`https://www.instagram.com/explore/tags/${tag}/`}
                target="_blank"
                rel="noreferrer"
                className="rounded-full bg-nwb-lilac/50 px-2 py-0.5 text-xs hover:bg-nwb-lilac"
              >
                #{tag}
              </a>
            );
          })}
        </p>
      )}
      {examples && examples.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-medium">Real examples (10k+ views)</p>
          <div className="mt-1 grid grid-cols-3 gap-2">
            {examples.map((e) => (
              <a key={e.id} href={e.url} target="_blank" rel="noreferrer" className="group block">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={e.thumb} alt={e.title} className="aspect-[9/16] w-full rounded-lg object-cover group-hover:opacity-80" />
                <span className="mt-1 block text-[11px] font-medium">▶ {Intl.NumberFormat("en", { notation: "compact" }).format(e.views)} views</span>
              </a>
            ))}
          </div>
        </div>
      )}
      <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
        {exampleLinks(t).map((l) => (
          <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className="underline">
            {l.label} ↗
          </a>
        ))}
      </p>
      {open && (
        <div className="mt-2 space-y-1 text-stone-700">
          {t.shots && t.shots.length > 0 && (
            <div>
              <span className="font-medium">What&apos;s on screen:</span>
              <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-xs">
                {t.shots.map((s, i) => (
                  <li key={i}>
                    <span className="text-stone-500">{s.time}</span> {s.what}
                  </li>
                ))}
              </ol>
            </div>
          )}
          <p>
            <span className="font-medium">Moves:</span> {t.moves}
          </p>
          <p>
            <span className="font-medium">Feel:</span> {t.feel}
          </p>
          <p>
            <span className="font-medium">Music:</span> {t.music}
          </p>
          <p>
            <span className="font-medium">Shot plan:</span> {t.recipe}
          </p>
        </div>
      )}
      <button type="button" onClick={() => setOpen(!open)} className="mt-2 self-start text-xs underline">
        {open ? "Less" : "More"}
      </button>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={onUse} className="rounded-full bg-black px-4 py-1.5 text-xs font-medium text-white">
          Make my version
        </button>
        {onSave && (
          <button type="button" onClick={onSave} disabled={saved} className="rounded-full border border-stone-300 px-4 py-1.5 text-xs disabled:opacity-50">
            {saved ? "Saved" : "Save"}
          </button>
        )}
        {onRemove && (
          <button type="button" onClick={onRemove} className="rounded-full border border-stone-300 px-4 py-1.5 text-xs">
            Remove
          </button>
        )}
      </div>
    </div>
  );
}
