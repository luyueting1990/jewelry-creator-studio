"use client";

import { useEffect, useId, useState } from "react";
import { listShoots } from "@/lib/library";

/** One picture the video needs: the start of a scene, or the halfway and finished pictures of a scene in which something changes. */
export type PictureSlot = { key: string; label: string; text: string };
export type OwnPicture = { image: string; blob: Blob };

type Saved = { url: string; label: string };
type Props = {
  slots: PictureSlot[];
  own: Record<string, OwnPicture>;
  disabled?: boolean;
  onPick: (key: string, picture: OwnPicture | null) => void;
};

/** The picture as it is, only cut to the shape of a Reel when it has another one. */
async function toReelShape(blob: Blob): Promise<OwnPicture> {
  const bitmap = await createImageBitmap(blob);
  const { width: w, height: h } = bitmap;
  const fits = Math.abs(w / h - 9 / 16) < 0.02;
  const cw = fits ? w : Math.min(w, (h * 9) / 16);
  const ch = fits ? h : Math.min(h, (w * 16) / 9);
  const scale = Math.min(1, 1080 / cw);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(cw * scale);
  canvas.height = Math.round(ch * scale);
  canvas.getContext("2d")!.drawImage(bitmap, (w - cw) / 2, (h - ch) / 2, cw, ch, 0, 0, canvas.width, canvas.height);
  const jpeg = await new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("Couldn't read this picture"))), "image/jpeg", 0.95));
  return { image: canvas.toDataURL("image/jpeg", 0.95), blob: jpeg };
}

/** Pictures the user already has: saved ones from My shoots, or a real photo. They are used as they are and never drawn again. */
export function OwnPictures({ slots, own, disabled, onPick }: Props) {
  const id = useId();
  const [open, setOpen] = useState<string | null>(null);
  const [saved, setSaved] = useState<Saved[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");

  useEffect(() => {
    if (!open) return; // read again every time: pictures made a moment ago are in it too
    let gone = false;
    listShoots()
      .then((shoots) => {
        if (gone) return;
        setSaved(
          shoots
            .flatMap((s) => s.shots.filter((x) => x.url && !x.path.endsWith(".mp4")).map((x) => ({ url: x.url!, label: `${x.revision?.startsWith("Scene ") ? x.revision : `Picture ${x.slot}`}, ${new Date(s.created_at).toLocaleDateString()}` })))
            .slice(0, 40),
        );
      })
      .catch(() => !gone && setSaved([]));
    return () => {
      gone = true;
    };
  }, [open]);

  async function use(key: string, get: () => Promise<Blob>) {
    setBusy(true);
    setFailed("");
    try {
      onPick(key, await toReelShape(await get()));
      setOpen(null);
    } catch {
      setFailed(key);
    } finally {
      setBusy(false);
    }
  }

  if (!slots.length) return null;
  return (
    <details className="mt-4 rounded-xl border border-stone-200 bg-white p-3 sm:p-4" open={Object.keys(own).length > 0 || undefined}>
      <summary className="cursor-pointer text-sm font-medium">
        Reuse a finished photo <span className="font-normal text-stone-500">(optional)</span>
      </summary>
      <p className="mt-1 text-xs text-stone-600">Choose one from My shoots or upload one. It stays exactly as it is. The AI makes only the ones you leave empty.</p>
      <ul className="mt-3 space-y-2">
        {slots.map((s) => (
          <li key={s.key} className="rounded-lg border border-stone-200 p-2">
            <div className="flex items-center gap-3">
              {own[s.key] ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={own[s.key].image} alt={`Your photo for ${s.label}`} className="h-20 w-11 shrink-0 rounded object-cover" />
              ) : (
                <span className="h-20 w-11 shrink-0 rounded border border-dashed border-stone-300" />
              )}
              <div className="w-0 min-w-0 flex-1">
                <p className="text-xs font-medium">{s.label}</p>
                <p className="truncate text-xs text-stone-500">{own[s.key] ? "Your photo, used as it is" : s.text}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                  <button
                    type="button"
                    disabled={disabled || busy}
                    aria-expanded={open === s.key}
                    onClick={() => setOpen(open === s.key ? null : s.key)}
                    className="rounded-full border border-stone-300 px-3 py-1.5 hover:border-black disabled:opacity-50"
                  >
                    {open === s.key ? "Close My shoots" : "Choose from My shoots"}
                  </button>
                  <label htmlFor={`${id}-${s.key}`} className={`rounded-full border border-stone-300 px-3 py-1.5 ${disabled || busy ? "opacity-50" : "cursor-pointer hover:border-black"}`}>
                    Upload one
                  </label>
                  <input
                    id={`${id}-${s.key}`}
                    type="file"
                    accept="image/*"
                    aria-label={`Upload a photo for ${s.label}`}
                    className="sr-only"
                    disabled={disabled || busy}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (file) void use(s.key, async () => file);
                    }}
                  />
                  {own[s.key] && (
                    <button type="button" disabled={disabled || busy} onClick={() => onPick(s.key, null)} className="underline disabled:opacity-50">
                      Remove
                    </button>
                  )}
                </div>
              </div>
            </div>
            {failed === s.key && <p className="mt-2 text-xs text-red-700">Couldn&apos;t open this photo. Try another one.</p>}
            {open === s.key && (
              <div className="mt-3">
                {!saved ? (
                  <p className="mt-2 text-xs text-stone-500">Loading My shoots…</p>
                ) : saved.length ? (
                  <div className="grid max-h-72 grid-cols-4 gap-2 overflow-y-auto sm:grid-cols-6">
                    {saved.map((p) => (
                      <button
                        key={p.url}
                        type="button"
                        disabled={busy}
                        title={p.label}
                        aria-label={`Use ${p.label}`}
                        onClick={() => void use(s.key, () => fetch(p.url).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status))))))}
                        className="overflow-hidden rounded border border-stone-200 hover:border-black disabled:opacity-50"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={p.url} alt="" loading="lazy" className="aspect-[9/16] w-full object-cover" />
                        <span className="block truncate px-1 py-0.5 text-[10px] text-stone-500">{p.label}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-stone-500">No saved photos yet. Upload one instead.</p>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}
