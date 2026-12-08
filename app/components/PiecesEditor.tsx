"use client";

import { JEWELRY, MEMBER_MAX_PIECES, maxPiecesFor, type JewelryType, type Plan } from "@/lib/brief";
import { PhotoPicker } from "./PhotoPicker";

export type PieceDraft = { id: number; type: JewelryType; photos: File[]; lengthMm: string; widthMm: string };

const TYPES = Object.keys(JEWELRY) as JewelryType[];
const CHIP: Record<JewelryType, string> = {
  earring: "border-nwb-pink bg-nwb-pink",
  ring: "border-nwb-lilac bg-nwb-lilac",
  bracelet: "border-nwb-sky bg-nwb-sky text-white",
  necklace: "border-nwb-mint bg-nwb-mint",
};
let nextId = 1;
export const newPiece = (type: JewelryType = "earring"): PieceDraft => ({
  id: nextId++,
  type,
  photos: [],
  lengthMm: "",
  widthMm: "",
});

export function pieceReady(p: PieceDraft): boolean {
  return p.photos.length > 0 && (p.type !== "earring" || (Number(p.lengthMm) > 0 && Number(p.widthMm) > 0));
}

export function PiecesEditor({
  pieces,
  onChange,
  plan = "free",
}: {
  pieces: PieceDraft[];
  onChange: (p: PieceDraft[]) => void;
  plan?: Plan;
}) {
  const limit = maxPiecesFor(plan);
  const update = (id: number, patch: Partial<PieceDraft>) =>
    onChange(pieces.map((p) => (p.id === id ? { ...p, ...patch } : p)));

  return (
    <div className="space-y-5">
      {pieces.map((p, i) => (
        <div key={p.id} className={pieces.length > 1 ? "space-y-4 rounded-xl border border-stone-200 p-4" : "space-y-4"}>
          <div className="flex items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={`Piece ${i + 1} type`}>
              {TYPES.map((t) => (
                <button
                  key={t}
                  type="button"
                  role="radio"
                  aria-checked={p.type === t}
                  onClick={() => update(p.id, { type: t })}
                  className={`rounded-full border px-4 py-1.5 text-sm ${
                    p.type === t ? `${CHIP[t]} font-semibold` : "border-stone-300 hover:border-stone-500"
                  }`}
                >
                  {JEWELRY[t].label}
                </button>
              ))}
            </div>
            {pieces.length > 1 && (
              <button
                type="button"
                onClick={() => onChange(pieces.filter((q) => q.id !== p.id))}
                className="text-sm text-stone-500 underline hover:text-stone-900"
              >
                Remove
              </button>
            )}
          </div>
          <PhotoPicker
            label={pieces.length > 1 ? `Piece ${i + 1} photos` : "Product photos"}
            hint={`1–4 photos. Include one worn on the ${JEWELRY[p.type].body} if you have it; it helps get the proportions right.`}
            max={4}
            files={p.photos}
            onChange={(photos) => update(p.id, { photos })}
          />
          {p.type === "earring" && (
            <div className="grid grid-cols-2 gap-4">
              {(
                [
                  ["Length (mm)", "lengthMm", "e.g. 65"],
                  ["Width (mm)", "widthMm", "e.g. 30"],
                ] as const
              ).map(([label, key, ph]) => (
                <label key={key} className="text-sm font-medium">
                  {label}
                  <input
                    type="number"
                    min={1}
                    inputMode="decimal"
                    value={p[key]}
                    placeholder={ph}
                    onChange={(e) => update(p.id, { [key]: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 font-normal outline-none focus:border-stone-900"
                  />
                </label>
              ))}
            </div>
          )}
        </div>
      ))}
      {pieces.length < limit && (
        <button
          type="button"
          onClick={() => onChange([...pieces, newPiece(pieces.some((p) => p.type === "necklace") ? "ring" : "necklace")])}
          className="rounded-lg border border-dashed border-stone-400 px-4 py-2 text-sm hover:border-stone-900"
        >
          + Combine another piece ({pieces.length}/{limit})
        </button>
      )}
      {limit < MEMBER_MAX_PIECES && (
        <p className="text-xs text-stone-500">
          Basic: up to {limit} pieces. Membership combines up to {MEMBER_MAX_PIECES} pieces in one shoot.
        </p>
      )}
      {pieces.length > 3 && (
        <p className="text-xs text-stone-500">With many pieces, 1–2 clear photos each works best (up to 12 photos in total).</p>
      )}
    </div>
  );
}
