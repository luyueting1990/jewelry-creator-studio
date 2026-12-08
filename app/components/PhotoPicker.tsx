"use client";

import { useEffect, useId, useMemo } from "react";

type Props = {
  label: string;
  hint: string;
  max: number;
  accept?: string;
  files: File[];
  onChange: (files: File[]) => void;
};

/** A drop-zone style picker that shows thumbnails and lets the user remove a file. */
export function PhotoPicker({ label, hint, max, accept = "image/*", files, onChange }: Props) {
  const id = useId();
  const urls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);

  function add(list: FileList | null) {
    if (!list) return;
    onChange([...files, ...Array.from(list)].slice(0, max));
  }

  return (
    <div>
      <div className="flex items-baseline justify-between">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        <span className="text-xs text-stone-500">
          {files.length}/{max}
        </span>
      </div>
      <p className="mt-1 text-xs text-stone-500">{hint}</p>
      <div className="mt-3 grid grid-cols-4 gap-2">
        {urls.map((u, i) => (
          <div key={u} className="group relative aspect-square overflow-hidden rounded-lg border border-stone-200 bg-stone-100">
            {files[i]?.type.startsWith("audio") ? (
              <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-2 text-center text-xs">
                <span className="text-2xl">♪</span>
                <span className="line-clamp-2 break-all">{files[i].name}</span>
                <audio src={u} controls className="w-full" />
              </div>
            ) : files[i]?.type.startsWith("video") ? (
              <video src={u} className="h-full w-full object-cover" muted />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={u} alt="" className="h-full w-full object-cover" />
            )}
            <button
              type="button"
              onClick={() => onChange(files.filter((_, j) => j !== i))}
              className="absolute right-1 top-1 rounded-full bg-black/60 px-2 text-xs text-white opacity-0 transition group-hover:opacity-100"
              aria-label="Remove"
            >
              ×
            </button>
          </div>
        ))}
        {files.length < max && (
          <label
            htmlFor={id}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              add(e.dataTransfer.files);
            }}
            className="flex aspect-square cursor-pointer items-center justify-center rounded-lg border border-dashed border-stone-300 text-2xl text-stone-400 transition hover:border-stone-500 hover:text-stone-600"
          >
            +
          </label>
        )}
      </div>
      <input
        id={id}
        type="file"
        accept={accept}
        multiple={max > 1}
        className="sr-only"
        onChange={(e) => {
          add(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}
