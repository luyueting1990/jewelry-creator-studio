"use client";

import { JEWELRY, MEMBER_MAX_PIECES, maxPiecesFor, type JewelryType, type Plan } from "@/lib/brief";
import { lengthFrom } from "@/lib/necklace";
import { useState } from "react";
import { PhotoPicker } from "./PhotoPicker";

export type PieceDraft = {
  id: number;
  type: JewelryType;
  photos: File[];
  lengthMm: string;
  widthMm: string;
  title?: string;
  fromLink?: boolean;
  mismatched?: boolean;
  /** How the AI understands the piece, confirmed or fixed by the user; every shot follows it. */
  description?: string;
};

const TYPES = Object.keys(JEWELRY) as JewelryType[];
const CHIP: Record<JewelryType, string> = {
  earring: "border-nwb-pink bg-nwb-pink",
  ring: "border-nwb-lilac bg-nwb-lilac",
  bracelet: "border-nwb-sky bg-nwb-sky text-white",
  necklace: "border-nwb-mint bg-nwb-mint",
};
/** Puts a transparent cutout on a white square with padding, as a JPEG product photo. */
async function onWhite(dataUri: string, name: string): Promise<File> {
  const img = await new Promise<HTMLImageElement>((ok, fail) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = fail;
    i.src = dataUri;
  });
  // Find the jewelry: the bounding box of the non-transparent pixels, so it fills the photo.
  const probe = document.createElement("canvas");
  probe.width = img.width;
  probe.height = img.height;
  const pctx = probe.getContext("2d")!;
  pctx.drawImage(img, 0, 0);
  const { data } = pctx.getImageData(0, 0, img.width, img.height);
  // Keep the biggest piece only: a cutout can include bits of a second earring or a strand of hair.
  const step = Math.max(1, Math.ceil(Math.max(img.width, img.height) / 400));
  const gw = Math.ceil(img.width / step);
  const gh = Math.ceil(img.height / step);
  const grid = new Uint8Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      let on = 0;
      for (let y = gy * step; y < Math.min(img.height, (gy + 1) * step) && !on; y++) {
        for (let x = gx * step; x < Math.min(img.width, (gx + 1) * step); x++) {
          if (data[(y * img.width + x) * 4 + 3] > 24) {
            on = 1;
            break;
          }
        }
      }
      grid[gy * gw + gx] = on;
    }
  }
  const seen = new Uint8Array(gw * gh);
  let best = { n: 0, x0: 0, y0: 0, x1: gw - 1, y1: gh - 1 };
  for (let start = 0; start < grid.length; start++) {
    if (!grid[start] || seen[start]) continue;
    const queue = [start];
    seen[start] = 1;
    let n = 0, bx0 = gw, by0 = gh, bx1 = 0, by1 = 0;
    while (queue.length) {
      const c = queue.pop()!;
      const cx = c % gw, cy = (c - cx) / gw;
      n++;
      if (cx < bx0) bx0 = cx;
      if (cx > bx1) bx1 = cx;
      if (cy < by0) by0 = cy;
      if (cy > by1) by1 = cy;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const nx = cx + dx, ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
          const k = ny * gw + nx;
          if (grid[k] && !seen[k]) {
            seen[k] = 1;
            queue.push(k);
          }
        }
      }
    }
    if (n > best.n) best = { n, x0: bx0, y0: by0, x1: bx1, y1: by1 };
  }
  let x0 = best.x0 * step, y0 = best.y0 * step;
  let x1 = Math.min(img.width - 1, (best.x1 + 1) * step - 1), y1 = Math.min(img.height - 1, (best.y1 + 1) * step - 1);
  if (x1 <= x0 || y1 <= y0) {
    x0 = 0;
    y0 = 0;
    x1 = img.width - 1;
    y1 = img.height - 1;
  }
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;
  const side = Math.round(Math.max(bw, bh) * 1.2);
  const out = Math.min(1600, Math.max(800, side)); // small cutouts are scaled up to a usable size
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = out;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, out, out);
  const scale = out / side;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, x0, y0, bw, bh, (out - bw * scale) / 2, (out - bh * scale) / 2, bw * scale, bh * scale);
  const blob = await new Promise<Blob>((ok) => canvas.toBlob((b) => ok(b!), "image/jpeg", 0.92));
  return new File([blob], name.replace(/\.\w+$/, "") + "-clean.jpg", { type: "image/jpeg" });
}

function CleanButton({ piece, onDone }: { piece: PieceDraft; onDone: (photos: File[]) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!piece.photos.length) return null;
  async function clean() {
    setBusy(true);
    setError("");
    try {
      // The first photo becomes the clean close-up; the others stay as they are (they help with size).
      const form = new FormData();
      form.set("photo", piece.photos[0]);
      form.set("type", piece.type);
      const res = await fetch("/api/cutout", { method: "POST", body: form });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      const file = await onWhite(json.image, piece.photos[0].name);
      onDone([file, ...piece.photos]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Cleanup failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="text-xs">
      <button type="button" onClick={clean} disabled={busy} className="rounded-full border border-black px-3 py-1.5 font-medium disabled:opacity-50">
        {busy ? "Cleaning…" : `✨ Make a clean close-up on white`}
      </button>
      <p className="mt-1 text-stone-500">No plain-background photo? This cuts your real {piece.type} out of the first photo (not redrawn) and adds it as photo 1.</p>
      {error && <p className="mt-1 text-stone-700">{error}</p>}
    </div>
  );
}

let nextId = 1;
export const newPiece = (type: JewelryType = "earring"): PieceDraft => ({
  id: nextId++,
  type,
  photos: [],
  lengthMm: "",
  widthMm: "",
});

export function pieceReady(p: PieceDraft): boolean {
  // Size is optional: with it, the app keeps the earring true to size and checks it; without, it follows the photos.
  return p.photos.length > 0;
}

async function dataUrlToFile(url: string, name: string): Promise<File> {
  const blob = await (await fetch(url)).blob();
  return new File([blob], name, { type: blob.type });
}

/** Paste a product page link; the server pulls its photos (and an earring's size if listed). */
function ProductLink({ type, onLoaded }: { type: JewelryType; onLoaded: (patch: Partial<PieceDraft>) => void }) {
  const [url, setUrl] = useState("");
  const [options, setOptions] = useState<{ name: string; files: File[] }[]>([]);
  const [chosen, setChosen] = useState(0);
  const [state, setState] = useState<"idle" | "loading" | "error" | "done">("idle");
  const [message, setMessage] = useState("");

  async function load() {
    setState("loading");
    setMessage("");
    try {
      const res = await fetch("/api/product-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, type }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      const photos = await Promise.all(
        (json.images as string[]).map((u, i) => dataUrlToFile(u, `product-${i + 1}`)),
      );
      const from = (list: unknown) => (Array.isArray(list) ? (list as number[]) : []).flatMap((n) => (photos[n] ? [photos[n]] : []));
      const opts = ((json.variants ?? []) as { name: string; photos: number[] }[]).map((v) => ({ name: v.name, files: from(v.photos) })).filter((v) => v.files.length);
      setOptions(opts);
      setChosen(0);
      // With color options, start with the first color; the user can pick another below.
      const best = opts.length > 1 ? opts[0].files : from(json.photos);
      const patch: Partial<PieceDraft> = { photos: (best.length ? best : photos).slice(0, 4), title: json.title };
      if (json.lengthMm) patch.lengthMm = String(json.lengthMm);
      if (json.widthMm) patch.widthMm = String(json.widthMm);
      onLoaded(patch);
      setState("done");
      setMessage(
        `${json.picked ? `Looked at all ${json.found ?? photos.length} photos` : `Got ${patch.photos?.length ?? 0} photo${patch.photos?.length === 1 ? "" : "s"}`}${json.title ? ` of “${json.title}”` : ""}${json.picked ? ` and picked the best for your ${type}` : ""}${
          json.lengthMm ? `, size ${json.lengthMm}${json.widthMm ? ` × ${json.widthMm}` : ""} mm from the listing` : ""
        }.${opts.length > 1 ? " Pick the color to shoot below." : ""}`,
      );
    } catch (e) {
      setState("error");
      setMessage(e instanceof Error ? e.message : "Couldn't read that link.");
    }
  }

  return (
    <div className="space-y-2">
      <label className="block text-sm font-medium">
        Product link
        <div className="mt-1 flex gap-2">
          <input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://yourshop.com/products/statement-hoops"
            className="min-w-0 flex-1 rounded-lg border border-stone-300 px-3 py-2 font-normal outline-none focus:border-black"
          />
          <button
            type="button"
            onClick={load}
            disabled={!url.trim() || state === "loading"}
            className="rounded-full bg-black px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
          >
            {state === "loading" ? "Getting…" : "Get photos"}
          </button>
        </div>
      </label>
      {message && <p className={`text-xs ${state === "error" ? "text-stone-900" : "text-stone-500"}`}>{message}</p>}
      {options.length > 1 && (
        <div>
          <p className="text-sm font-medium">Color</p>
          <div className="mt-1 flex flex-wrap gap-2">
            {options.map((o, i) => (
              <button
                key={o.name + i}
                type="button"
                onClick={() => {
                  setChosen(i);
                  onLoaded({ photos: o.files.slice(0, 4) });
                }}
                className={`rounded-full border px-3 py-1 text-xs ${chosen === i ? "border-black bg-black text-white" : "border-stone-300 hover:border-black"}`}
              >
                {o.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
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

  const type = pieces[0].type;
  const label = JEWELRY[type].label;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-4 gap-2 sm:flex sm:flex-wrap" role="radiogroup" aria-label="Jewelry type">
        {TYPES.map((t) => (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={type === t}
            onClick={() => onChange(pieces.map((p) => ({ ...p, type: t })))}
            className={`rounded-full border px-2 py-1.5 text-center text-sm sm:px-4 ${
              type === t ? `${CHIP[t]} font-semibold` : "border-stone-300 hover:border-stone-500"
            }`}
          >
            {JEWELRY[t].label}
          </button>
        ))}
      </div>
      {pieces.map((p, i) => (
        <div key={p.id} className="space-y-4 rounded-xl border border-stone-200 p-4">
          <div className="flex items-center justify-between gap-3">
            <p className="font-display text-lg font-bold">
              {label} {i + 1}
            </p>
            {pieces.length > 1 && (
              <button
                type="button"
                onClick={() => onChange(pieces.filter((q) => q.id !== p.id))}
                aria-label={`Delete ${label.toLowerCase()} ${i + 1}`}
                title="Delete"
                className="rounded-full p-2 text-stone-500 transition hover:bg-stone-100 hover:text-black"
              >
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" />
                </svg>
              </button>
            )}
          </div>
          <div className="inline-flex rounded-full border border-stone-300 p-1 text-xs" role="tablist">
            {(
              [
                [false, "Upload photos"],
                [true, "Product link"],
              ] as const
            ).map(([isLink, label]) => (
              <button
                key={label}
                type="button"
                role="tab"
                aria-selected={Boolean(p.fromLink) === isLink}
                onClick={() => update(p.id, { fromLink: isLink, photos: [] })}
                className={`rounded-full px-3 py-1 ${Boolean(p.fromLink) === isLink ? "bg-black text-white" : "text-stone-600"}`}
              >
                {label}
              </button>
            ))}
          </div>
          {p.fromLink && (
            <ProductLink
              type={type}
              onLoaded={(patch) => {
                // A product this brand already checked comes back with its confirmed description.
                const saved = patch.title ? savedDescription(patch.title, type) : undefined;
                update(p.id, saved ? { ...patch, description: saved } : patch);
              }}
            />
          )}
          {p.fromLink ? (
            p.photos.length > 0 && (
              <PhotoPicker
                label="Photos from the link"
                hint="Remove any that don't show the piece, and add your own close-up with + if you have one. Keep at least one close-up of the piece alone: in worn photos it's tiny and the AI guesses the details."
                max={Math.max(4, p.photos.length)}
                files={p.photos}
                onChange={(photos) => update(p.id, { photos, description: undefined })}
              />
            )
          ) : (
            <PhotoPicker
              label="Product photos"
              hint={`1–4 photos. Best results: first a sharp close-up of the piece alone on a plain background, filling most of the photo, so the AI copies every detail. Then, if you have it, one worn on the ${JEWELRY[p.type].body} for the size.`}
              max={4}
              files={p.photos}
              onChange={(photos) => update(p.id, { photos, description: undefined })}
            />
          )}
          {p.photos.length > 0 && !p.photos[0].name.includes("-clean") && (
            <CleanButton piece={p} onDone={(photos) => update(p.id, { photos: p.fromLink ? photos : photos.slice(0, 4) })} />
          )}
          {p.type === "earring" && (
            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                checked={Boolean(p.mismatched)}
                onChange={(e) => update(p.id, { mismatched: e.target.checked })}
                className="mt-1"
              />
              <span>
                Mismatched pair
                <span className="block text-xs text-stone-500">
                  Left and right are different designs. Add a photo of each; one goes on each ear.
                </span>
              </span>
            </label>
          )}
          {p.photos.length > 0 && (
            <PieceCheck
              piece={p}
              onChange={(description) => {
                update(p.id, { description });
                if (p.title && description !== undefined) rememberDescription(p.title, p.type, description);
              }}
            />
          )}
          {p.type === "earring" && (
            <fieldset>
              <legend className="text-sm font-medium">
                Size <span className="font-normal text-stone-500">(optional)</span>
              </legend>
              <p className="mt-0.5 text-xs text-stone-500">Helps keep the earring true to size{p.fromLink ? ". Filled in from the listing when it says." : "."}</p>
              <div className="mt-2 grid grid-cols-2 gap-3 sm:gap-4">
                {(
                  [
                    ["Length (mm)", "lengthMm", "e.g. 65"],
                    ["Width (mm)", "widthMm", "e.g. 30"],
                  ] as const
                ).map(([label, key, ph]) => (
                  <label key={key} className="text-xs text-stone-600">
                    {label}
                    <input
                      type="number"
                      min={1}
                      inputMode="decimal"
                      value={p[key]}
                      placeholder={ph}
                      onChange={(e) => update(p.id, { [key]: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-900 outline-none focus:border-stone-900"
                    />
                  </label>
                ))}
              </div>
            </fieldset>
          )}
        </div>
      ))}
      {pieces.length < limit && (
        <button
          type="button"
          onClick={() => onChange([...pieces, newPiece(type)])}
          className="rounded-lg border border-dashed border-stone-400 px-4 py-2 text-sm hover:border-stone-900"
        >
          + Add another {label.toLowerCase()} ({pieces.length}/{limit})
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

/** Step 1 of understanding: the AI says what it sees in the photos (parts, how it's worn); the user confirms or fixes it. */
function PieceCheck({ piece, onChange }: { piece: PieceDraft; onChange: (description: string | undefined) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function check() {
    setBusy(true);
    setError("");
    try {
      const form = new FormData();
      piece.photos.slice(0, 4).forEach((f) => form.append("photos", f));
      form.set("type", piece.type);
      if (piece.mismatched) form.set("mismatched", "1");
      const res = await fetch("/api/product/describe", { method: "POST", body: form });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      onChange(json.description);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't read the photos.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="rounded-xl border border-stone-200 bg-stone-50 p-3">
      <p className="text-sm font-medium">How the AI sees this {piece.type}</p>
      <p className="mt-0.5 text-xs text-stone-500">Free. Check it before making anything: every photo and video follows this. Fix anything wrong, especially how it&apos;s worn.</p>
      {piece.description !== undefined ? (
        <textarea
          value={piece.description}
          onChange={(e) => onChange(e.target.value)}
          rows={4}
          maxLength={900}
          className="mt-2 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-stone-900"
        />
      ) : null}
      <button type="button" onClick={check} disabled={busy} className="mt-2 rounded-full border border-stone-300 bg-white px-4 py-1.5 text-xs font-medium disabled:opacity-50">
        {busy ? "Looking at your photos…" : piece.description !== undefined ? "Read the photos again" : "✨ Check how the AI sees it (free)"}
      </button>
      {error && <p className="mt-1 text-xs text-red-700">{error}</p>}
    </div>
  );
}

/** Confirmed descriptions, kept on this device per product (by its listing title), so each product is checked once. */
const DESC_KEY = "nwb-piece-descriptions";
function savedDescription(title: string, type: JewelryType): string | undefined {
  try {
    const all = JSON.parse(localStorage.getItem(DESC_KEY) ?? "{}") as Record<string, string>;
    // A set has one title for two pieces, so the type belongs to the name. Older texts were kept without it.
    const text = all[`${title} (${type})`] ?? (type === "earring" ? all[title] : undefined);
    // A necklace text without a measured length is from before the app could read it.
    return type === "necklace" && text && !lengthFrom(text) ? undefined : text;
  } catch {
    return undefined;
  }
}
function rememberDescription(title: string, type: JewelryType, description: string) {
  try {
    const all = JSON.parse(localStorage.getItem(DESC_KEY) ?? "{}") as Record<string, string>;
    all[`${title} (${type})`] = description.slice(0, 900);
    localStorage.setItem(DESC_KEY, JSON.stringify(all));
  } catch {
    /* storage unavailable: it still works for this session */
  }
}
