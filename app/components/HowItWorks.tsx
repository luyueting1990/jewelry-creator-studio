"use client";

import { useState, useSyncExternalStore } from "react";

const KEY = "jcs-how-it-works-dismissed";

const STEPS = [
  ["Add your jewelry", "Upload 1–4 photos or paste a product link. Earrings also take their size in mm."],
  ["Pick a model", "Your own photos, an AI model you describe, or no model for still life."],
  ["Show the style", "A post, screenshot or video you love, or write a storyline."],
  ["Make photos or a video", "Pick 1, 2 or 4 photos, or a 5-second video with a motion style. Regenerations are free."],
] as const;

/** A short first-visit guide above the studio, which the visitor can close for good. */
export function HowItWorks() {
  // Read the "closed before" flag from this browser; the server always renders the guide hidden.
  const dismissedBefore = useSyncExternalStore(
    () => () => {},
    () => {
      try {
        return localStorage.getItem(KEY) === "1";
      } catch {
        return false;
      }
    },
    () => true,
  );
  const [closedNow, setClosedNow] = useState(false);
  const show = !dismissedBefore && !closedNow;

  function close() {
    setClosedNow(true);
    try {
      localStorage.setItem(KEY, "1");
    } catch {
      // Storage can be unavailable (private mode); the guide just shows again next time.
    }
  }

  if (!show) return null;
  return (
    <section className="relative mt-8 rounded-2xl border border-black/10 bg-nwb-pink/30 p-5">
      <button type="button" onClick={close} aria-label="Close the guide" className="absolute right-3 top-2 px-2 text-lg text-stone-500 hover:text-black">
        ×
      </button>
      <p className="font-display text-lg font-bold">How it works</p>
      <ol className="mt-3 grid gap-3 sm:grid-cols-2">
        {STEPS.map(([title, text], i) => (
          <li key={title} className="flex gap-3 text-sm">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-black text-xs font-black text-white">{i + 1}</span>
            <span>
              <strong>{title}.</strong> {text}
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-xs text-stone-600">Sign in to save every shoot. You can try the whole flow first in demo mode.</p>
    </section>
  );
}
