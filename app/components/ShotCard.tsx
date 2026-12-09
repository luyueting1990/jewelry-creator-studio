"use client";

import { useState } from "react";
import type { ScaleResult } from "@/lib/scale-check";
import { useOwner } from "./useOwner";

export type Shot = { id: string; slot: number; url: string | null; demo: boolean; error?: string };
export type Check = ScaleResult | { skipped: string };

/** Regenerations included per shot on Basic; plans raise it once accounts exist (M5). */
export const INCLUDED_REGENERATIONS = 3;

type Props = {
  n: number;
  versions: Shot[];
  checks: Record<string, Check | undefined>;
  busy: boolean;
  disabled: boolean;
  onRegenerate: (revision: string) => void;
  onIdeas: (shot: Shot) => Promise<string[]>;
  onVideo: (shot: Shot) => void;
  isVideoShot: boolean;
  aspect?: "4:5" | "1:1" | "9:16";
};

/** Saves a shot as a JPG. On phones it opens the share sheet so "Save Image" puts it in Photos. */
async function saveJpg(url: string, name: string) {
  const blob = await fetch(url).then((r) => r.blob());
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0);
  const jpg = await new Promise<Blob>((ok, fail) =>
    canvas.toBlob((b) => (b ? ok(b) : fail(new Error("jpg failed"))), "image/jpeg", 0.92),
  );
  const file = new File([jpg], name, { type: "image/jpeg" });
  const touch = window.matchMedia("(pointer: coarse)").matches;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
    }
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(jpg);
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

const ASPECT_CLASS = { "4:5": "aspect-[4/5]", "1:1": "aspect-square", "9:16": "aspect-[9/16]" } as const;

export function ShotCard({ n, versions, checks, busy, disabled, onRegenerate, onIdeas, onVideo, isVideoShot, aspect = "4:5" }: Props) {
  const [view, setView] = useState(versions.length - 1);
  const [seen, setSeen] = useState(versions.length);
  const [ideas, setIdeas] = useState<string[] | null>(null);
  const [loadingIdeas, setLoadingIdeas] = useState(false);
  const [revision, setRevision] = useState("");

  // Jump to the newest version when one arrives.
  if (versions.length !== seen) {
    setSeen(versions.length);
    setView(versions.length - 1);
    setIdeas(null);
    setRevision("");
  }

  const shot = versions[Math.min(view, versions.length - 1)];
  const check = checks[shot.id];
  const used = versions.length - 1;
  const owner = useOwner();
  const left = owner ? Infinity : INCLUDED_REGENERATIONS - used;

  async function loadIdeas() {
    setLoadingIdeas(true);
    try {
      setIdeas(await onIdeas(shot));
    } finally {
      setLoadingIdeas(false);
    }
  }

  return (
    <figure className="overflow-hidden rounded-2xl border border-black/10 bg-white">
      <div className="relative">
        {shot.url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={shot.url} alt={`Shot ${n}, version ${view + 1}`} className={`${ASPECT_CLASS[aspect]} w-full object-cover`} />
        ) : (
          <div className={`flex ${ASPECT_CLASS[aspect]} items-center justify-center bg-gradient-to-br from-nwb-pink/40 to-nwb-lilac/40 p-6 text-center text-sm text-stone-600`}>
            {shot.demo ? `Shot ${n}, version ${view + 1}, appears here once the Gemini API key is added.` : `Shot ${n} failed: ${shot.error}`}
          </div>
        )}
        {busy && (
          <div className="absolute inset-0 flex items-center justify-center bg-white/70 text-sm font-medium">Reshooting…</div>
        )}
        {check && "flagged" in check && (
          <span
            className={`absolute left-3 top-3 rounded-full px-3 py-1 text-xs font-medium ${
              check.flagged ? "bg-nwb-orange text-white" : "bg-nwb-mint"
            }`}
            title={`Earring-to-ear ratio: expected ${check.expected}, measured ${check.measured}`}
          >
            {check.flagged ? `Size ${check.errorPct}% off` : `Size OK (${check.errorPct}% off)`}
          </span>
        )}
      </div>

      <figcaption className="space-y-3 px-4 py-3 text-sm">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            Shot {n}
            {versions.length > 1 && (
              <span className="flex items-center gap-1 text-stone-500">
                <button type="button" onClick={() => setView(Math.max(0, view - 1))} disabled={view === 0} className="px-1 disabled:opacity-30" aria-label="Previous version">
                  ‹
                </button>
                v{view + 1}/{versions.length}
                <button type="button" onClick={() => setView(Math.min(versions.length - 1, view + 1))} disabled={view === versions.length - 1} className="px-1 disabled:opacity-30" aria-label="Next version">
                  ›
                </button>
              </span>
            )}
          </span>
          <span className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onVideo(shot)}
            className={`rounded-full px-3 py-1 text-xs font-medium ${isVideoShot ? "bg-nwb-cobalt text-white" : "border border-stone-300 hover:border-black"}`}
          >
            {isVideoShot ? "In the video ▶" : "Make video ▶"}
          </button>
          {shot.url && (
            <button
              type="button"
              onClick={() => {
                const url = shot.url!;
                saveJpg(url, `jewelry-creator-studio-shot-${n}-v${view + 1}.jpg`).catch(() => window.open(url, "_blank"));
              }}
              className="underline"
            >
              Save JPG
            </button>
          )}
          </span>
        </div>

        {ideas ? (
          <div className="flex flex-wrap gap-2">
            {ideas.map((idea) => (
              <button
                key={idea}
                type="button"
                onClick={() => setRevision(idea)}
                className={`rounded-full border px-3 py-1 text-xs ${revision === idea ? "border-black bg-nwb-lilac" : "border-stone-300 hover:border-stone-500"}`}
              >
                {idea}
              </button>
            ))}
          </div>
        ) : (
          <button type="button" onClick={loadIdeas} disabled={loadingIdeas || disabled} className="text-xs underline disabled:opacity-40">
            {loadingIdeas ? "Thinking of ideas…" : "Get revision ideas"}
          </button>
        )}

        <div className="flex gap-2">
          <input
            value={revision}
            onChange={(e) => setRevision(e.target.value)}
            maxLength={300}
            placeholder="What should change? (optional)"
            className="min-w-0 flex-1 rounded-lg border border-stone-300 px-3 py-1.5 text-xs outline-none focus:border-black"
          />
          <button
            type="button"
            onClick={() => onRegenerate(revision)}
            disabled={disabled || busy || left <= 0}
            className="rounded-full bg-black px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40"
          >
            Regenerate
          </button>
        </div>
        <p className="text-xs text-stone-500">
          {owner ? "Unlimited regenerations (owner)." : left > 0 ? `${left} of ${INCLUDED_REGENERATIONS} regenerations left for this shot.` : "No regenerations left on Basic. Plans add more."}
        </p>
      </figcaption>
    </figure>
  );
}
