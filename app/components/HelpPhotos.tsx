"use client";

import { useCallback, useId, useState } from "react";
import { MAX_HELP_NAME, MAX_HELP_PHOTOS, freeName, nameFromFile } from "@/lib/help-photos";

export type HelpPhoto = { id: string; name: string; file: File };

type Props = {
  photos: HelpPhoto[];
  /** Which scenes mention this photo, starting at 1. */
  usedIn: (name: string) => number[];
  /** @names in the prompt that no photo has. */
  unknown: string[];
  disabled?: boolean;
  onAdd: (photos: HelpPhoto[]) => void;
  onRemove: (id: string) => void;
  onRename: (id: string, name: string) => void;
  /** Writes @name into the prompt. */
  onMention: (name: string) => void;
};

/** Help photos travel with every picture request, so they are kept small: 1280 px JPEG. */
async function small(file: File): Promise<File> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.fillStyle = "#fff"; // a cut-out with a clear background stays clean
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.85));
    return blob ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
  } catch {
    return file;
  }
}

/** Optional reference photos the user names and mentions in the prompt with @name. */
export function HelpPhotos({ photos, usedIn, unknown, disabled, onAdd, onRemove, onRename, onMention }: Props) {
  const id = useId();
  const [error, setError] = useState("");

  async function add(list: FileList | null) {
    const picked = Array.from(list ?? []).filter((f) => f.type.startsWith("image/"));
    if (!picked.length) {
      if (list?.length) setError("Help photos must be pictures.");
      return;
    }
    const room = MAX_HELP_PHOTOS - photos.length;
    setError(picked.length > room ? `You can add up to ${MAX_HELP_PHOTOS} help photos.` : "");
    const taken = photos.map((p) => p.name);
    const next: HelpPhoto[] = [];
    for (const f of picked.slice(0, room)) {
      const name = nameFromFile(f.name, taken);
      taken.push(name);
      next.push({ id: `${Date.now()}-${name}`, name, file: await small(f) });
    }
    onAdd(next);
  }

  return (
    <div className="mt-4 rounded-xl border border-stone-200 bg-white p-3 sm:p-4">
      <p className="text-sm font-medium">
        Help photos <span className="font-normal text-stone-500">(optional)</span>
      </p>
      <p className="mt-1 text-xs text-stone-600">
        Add a background, a flower or anything the AI should copy. Name it, then write that name with @ in the scene that needs it, like “a hand holds @rose”.
      </p>
      {photos.length > 0 && (
        <ul className="mt-3 space-y-2">
          {photos.map((p) => (
            <Row key={p.id} photo={p} scenes={usedIn(p.name)} taken={photos.filter((x) => x.id !== p.id).map((x) => x.name)} disabled={disabled} onRemove={onRemove} onRename={onRename} onMention={onMention} />
          ))}
        </ul>
      )}
      {photos.length < MAX_HELP_PHOTOS && (
        <label
          htmlFor={id}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (!disabled) void add(e.dataTransfer.files);
          }}
          className={`mt-3 inline-block rounded-full border border-dashed border-stone-400 px-4 py-2 text-xs ${disabled ? "opacity-50" : "cursor-pointer hover:border-black"}`}
        >
          + Add a photo
        </label>
      )}
      <input
        id={id}
        type="file"
        accept="image/*"
        multiple
        disabled={disabled}
        className="sr-only"
        onChange={(e) => {
          void add(e.target.files);
          e.target.value = "";
        }}
      />
      {error && <p className="mt-2 text-xs text-amber-700">{error}</p>}
      {unknown.length > 0 && (
        <p className="mt-2 text-xs text-amber-700">
          No photo is named {unknown.map((n) => `@${n}`).join(", ")}. Add it here, or rename a photo.
        </p>
      )}
    </div>
  );
}

function Row({ photo, scenes, taken, disabled, onRemove, onRename, onMention }: { photo: HelpPhoto; scenes: number[]; taken: string[]; disabled?: boolean } & Pick<Props, "onRemove" | "onRename" | "onMention">) {
  // The preview link lives exactly as long as its picture is on screen.
  const preview = useCallback(
    (img: HTMLImageElement | null) => {
      if (!img) return;
      const url = URL.createObjectURL(photo.file);
      img.src = url;
      return () => URL.revokeObjectURL(url);
    },
    [photo.file],
  );
  const [draft, setDraft] = useState(photo.name);

  function commit() {
    const name = draft.trim() ? freeName(draft, taken) : photo.name;
    setDraft(name);
    if (name !== photo.name) onRename(photo.id, name);
  }

  return (
    <li className="flex items-center gap-3">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img ref={preview} alt="" className="h-14 w-14 shrink-0 rounded-lg border border-stone-200 object-cover" />
      <div className="min-w-0 flex-1">
        <label className="flex items-center gap-1 text-sm">
          <span className="text-stone-500" aria-hidden>
            @
          </span>
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            disabled={disabled}
            maxLength={MAX_HELP_NAME}
            aria-label="Photo name"
            className="w-full max-w-40 rounded-lg border border-stone-300 px-2 py-1 text-sm outline-none focus:border-black disabled:text-stone-500"
          />
        </label>
        <p className="mt-1 text-xs text-stone-600">
          {scenes.length ? (
            `Used in scene ${scenes.join(", ")}`
          ) : (
            <button type="button" onClick={() => onMention(photo.name)} disabled={disabled} className="underline disabled:opacity-40">
              Not used yet: add @{photo.name} to the prompt
            </button>
          )}
        </p>
      </div>
      <button type="button" onClick={() => onRemove(photo.id)} disabled={disabled} className="shrink-0 px-2 text-xs text-stone-500 underline disabled:opacity-40">
        Remove
      </button>
    </li>
  );
}
