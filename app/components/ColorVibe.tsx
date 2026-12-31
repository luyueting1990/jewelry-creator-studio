"use client";

import { useId, useState } from "react";
import { STRENGTHS, vibeWords, type ColorVibe as Vibe, type Strength } from "@/lib/color-vibe";
import { readColors } from "@/lib/read-colors";

export type PickedVibe = { name: string; colors: Vibe; strength: Strength };

type Props = {
  vibe: PickedVibe | null;
  disabled?: boolean;
  onChange: (vibe: PickedVibe | null) => void;
};

/** Optional second video (or photo): only its light and colors are copied. Read in the browser, free. */
export function ColorVibe({ vibe, disabled, onChange }: Props) {
  const id = useId();
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");

  async function read(file: File | undefined) {
    if (!file) return;
    if (!/^(video|image)\//.test(file.type)) {
      setError("Pick a video or a photo.");
      return;
    }
    setError("");
    setReading(true);
    try {
      onChange({ name: file.name, colors: await readColors([file]), strength: vibe?.strength ?? "medium" });
    } catch {
      setError("The colors of this file can't be read here. Try an MP4 video or a JPG photo.");
    } finally {
      setReading(false);
    }
  }

  return (
    <div className="mt-4 rounded-xl border border-stone-200 bg-white p-3 sm:p-4">
      <p className="text-sm font-medium">
        Color vibe <span className="font-normal text-stone-500">(optional)</span>
      </p>
      <p className="mt-1 text-xs text-stone-600">Add a second video or a photo whose colors you love. Only its light and colors are copied, nothing else. Free.</p>
      {vibe && (
        <>
          <div className="mt-3 flex items-center gap-3">
            <span className="flex h-9 w-28 shrink-0 overflow-hidden rounded-lg border border-stone-200" aria-hidden>
              {vibe.colors.swatches.map((c, i) => (
                <span key={i} className="flex-1" style={{ background: c }} />
              ))}
            </span>
            <p className="min-w-0 flex-1 text-xs text-stone-600">
              <span className="block truncate font-medium text-black">{vibe.name}</span>
              {vibeWords(vibe.colors)}
            </p>
            <button type="button" onClick={() => onChange(null)} disabled={disabled} className="shrink-0 px-2 text-xs text-stone-500 underline disabled:opacity-40">
              Remove
            </button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2" role="radiogroup" aria-label="How strong the color vibe is">
            {STRENGTHS.map((s) => (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={vibe.strength === s.id}
                onClick={() => onChange({ ...vibe, strength: s.id })}
                disabled={disabled}
                className={`rounded-full border px-3 py-1.5 text-xs disabled:opacity-50 ${vibe.strength === s.id ? "border-black bg-black text-white" : "border-stone-300 bg-white"}`}
              >
                {s.label}
              </button>
            ))}
          </div>
          {vibe.strength === "strong" && <p className="mt-2 text-xs text-stone-600">Strong can shift your jewelry&apos;s color a little. Check it before you post.</p>}
        </>
      )}
      <label
        htmlFor={id}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (!disabled) void read(e.dataTransfer.files[0]);
        }}
        className={`mt-3 inline-block rounded-full border border-dashed border-stone-400 px-4 py-2 text-xs ${disabled || reading ? "opacity-50" : "cursor-pointer hover:border-black"}`}
      >
        {reading ? "Reading the colors…" : vibe ? "Use another one" : "+ Add a video or photo"}
      </label>
      <input
        id={id}
        type="file"
        accept="video/*,image/*"
        disabled={disabled || reading}
        className="sr-only"
        onChange={(e) => {
          void read(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {error && <p className="mt-2 text-xs text-amber-700">{error}</p>}
    </div>
  );
}
