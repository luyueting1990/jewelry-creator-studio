"use client";

import { useState } from "react";
import type { Brief } from "@/lib/brief";
import { PhotoPicker } from "./PhotoPicker";

type Shot = { id: string; url: string | null; demo: boolean; error?: string };

function Section({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-6">
      <h2 className="flex items-center gap-3 text-lg font-semibold">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-stone-900 text-sm text-white">{n}</span>
        {title}
      </h2>
      <div className="mt-5 space-y-5">{children}</div>
    </section>
  );
}

export function Studio() {
  const [product, setProduct] = useState<File[]>([]);
  const [lengthMm, setLengthMm] = useState("");
  const [widthMm, setWidthMm] = useState("");
  const [model, setModel] = useState<File[]>([]);
  const [consent, setConsent] = useState(false);
  const [modelMode, setModelMode] = useState<"photos" | "ai">("photos");
  const [modelDescription, setModelDescription] = useState("");
  const [refFiles, setRefFiles] = useState<File[]>([]);
  const [refLink, setRefLink] = useState("");
  const [storyline, setStoryline] = useState("");

  const [brief, setBrief] = useState<Brief | null>(null);
  const [scale, setScale] = useState("");
  const [shots, setShots] = useState<Shot[]>([]);
  const [demo, setDemo] = useState(false);
  const [busy, setBusy] = useState<"brief" | "shots" | null>(null);
  const [error, setError] = useState("");

  const inputsReady =
    product.length > 0 &&
    Number(lengthMm) > 0 &&
    Number(widthMm) > 0 &&
    (modelMode === "photos" ? model.length > 0 && consent : modelDescription.trim().length > 10) &&
    (refFiles.length > 0 || refLink.trim() || storyline.trim().length > 10);

  async function createBrief() {
    setBusy("brief");
    setError("");
    setShots([]);
    const form = new FormData();
    form.set("lengthMm", lengthMm);
    form.set("widthMm", widthMm);
    form.set("referenceLink", refLink);
    form.set("storyline", storyline);
    if (refFiles[0]) form.set("reference", refFiles[0]);
    try {
      const res = await fetch("/api/brief", { method: "POST", body: form });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setBrief(json.brief);
      setScale(json.scale);
      setDemo(json.demo);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(null);
    }
  }

  async function generate() {
    if (!brief) return;
    setBusy("shots");
    setError("");
    const form = new FormData();
    product.forEach((f) => form.append("product", f));
    if (modelMode === "photos") model.forEach((f) => form.append("model", f));
    else form.set("modelDescription", modelDescription);
    form.set("brief", JSON.stringify(brief));
    form.set("scale", scale);
    try {
      const res = await fetch("/api/generate", { method: "POST", body: form });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setShots(json.shots);
      setDemo(json.demo);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <Section n={1} title="The earring">
        <PhotoPicker
          label="Product photos"
          hint="1–4 photos. Include one on the ear if you have it; it helps the model get the scale right."
          max={4}
          files={product}
          onChange={setProduct}
        />
        <div className="grid grid-cols-2 gap-4">
          {[
            ["Length (mm)", lengthMm, setLengthMm, "e.g. 65"],
            ["Width (mm)", widthMm, setWidthMm, "e.g. 30"],
          ].map(([label, value, set, ph]) => (
            <label key={label as string} className="text-sm font-medium">
              {label as string}
              <input
                type="number"
                min={1}
                inputMode="decimal"
                value={value as string}
                placeholder={ph as string}
                onChange={(e) => (set as (v: string) => void)(e.target.value)}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 font-normal outline-none focus:border-stone-900"
              />
            </label>
          ))}
        </div>
      </Section>

      <Section n={2} title="The model">
        <div className="inline-flex rounded-full border border-stone-300 p-1 text-sm" role="tablist">
          {(
            [
              ["photos", "Use model photos"],
              ["ai", "Describe an AI model"],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              role="tab"
              aria-selected={modelMode === mode}
              onClick={() => setModelMode(mode)}
              className={`rounded-full px-4 py-1.5 transition ${modelMode === mode ? "bg-stone-900 text-white" : "text-stone-600"}`}
            >
              {label}
            </button>
          ))}
        </div>
        {modelMode === "photos" ? (
          <>
            <PhotoPicker label="Model photos" hint="2–3 clear photos of the face, one in profile if possible." max={3} files={model} onChange={setModel} />
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1" />
              <span>This is me, or I have this person&apos;s permission to use their photos.</span>
            </label>
          </>
        ) : (
          <label className="block text-sm font-medium">
            Describe the model
            <textarea
              value={modelDescription}
              onChange={(e) => setModelDescription(e.target.value)}
              rows={3}
              maxLength={500}
              placeholder="e.g. woman in her late 20s, East Asian, sleek black bob, freckles, minimal makeup, cream knit top"
              className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 font-normal outline-none focus:border-stone-900"
            />
            <span className="mt-1 block text-xs font-normal text-stone-500">
              The app creates a fictional person from this description, so no consent is needed.
            </span>
          </label>
        )}
      </Section>

      <Section n={3} title="Style and story">
        <label className="block text-sm font-medium">
          Post link
          <input
            type="url"
            value={refLink}
            onChange={(e) => setRefLink(e.target.value)}
            placeholder="https://www.instagram.com/p/…"
            className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 font-normal outline-none focus:border-stone-900"
          />
        </label>
        <PhotoPicker
          label="Or upload a screenshot or video"
          hint="One image, or a video up to 30 seconds and 20 MB. Uploads read best: social apps often block link previews."
          max={1}
          accept="image/*,video/*"
          files={refFiles}
          onChange={setRefFiles}
        />
        <label className="block text-sm font-medium">
          Storyline for the video <span className="font-normal text-stone-500">(optional with a reference, or use it on its own)</span>
          <textarea
            value={storyline}
            onChange={(e) => setStoryline(e.target.value)}
            rows={3}
            maxLength={1000}
            placeholder="e.g. She steps out of the shade into golden-hour light, turns her head, and the earring catches the sun."
            className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 font-normal outline-none focus:border-stone-900"
          />
        </label>
      </Section>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={!inputsReady || busy !== null}
          onClick={createBrief}
          className="rounded-full bg-stone-900 px-6 py-3 text-sm font-medium text-white transition hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {busy === "brief" ? "Reading the reference…" : brief ? "Redo the brief" : "Create shot brief"}
        </button>
        {!inputsReady && <span className="text-xs text-stone-500">Fill in all three sections to continue.</span>}
      </div>

      {error && <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

      {brief && (
        <section className="rounded-2xl border border-stone-200 bg-white p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Shot brief</h2>
            {demo && <span className="rounded-full bg-amber-100 px-3 py-1 text-xs text-amber-800">Demo mode: no API key yet</span>}
          </div>
          <dl className="mt-4 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            {(["lighting", "framing", "pose", "background", "mood", "camera"] as const).map((k) => (
              <div key={k}>
                <dt className="text-xs uppercase tracking-wide text-stone-500">{k}</dt>
                <dd>{brief[k]}</dd>
              </div>
            ))}
            <div>
              <dt className="text-xs uppercase tracking-wide text-stone-500">palette</dt>
              <dd>{brief.palette.join(", ")}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs uppercase tracking-wide text-stone-500">scale</dt>
              <dd>{scale}</dd>
            </div>
          </dl>
          <button
            type="button"
            disabled={busy !== null}
            onClick={generate}
            className="mt-6 rounded-full bg-rose-600 px-6 py-3 text-sm font-medium text-white transition hover:bg-rose-500 disabled:opacity-40"
          >
            {busy === "shots" ? "Shooting 4 photos… (about 30 seconds)" : "Generate 4 shots"}
          </button>
        </section>
      )}

      {shots.length > 0 && (
        <section>
          <h2 className="text-lg font-semibold">Shots</h2>
          <div className="mt-4 grid grid-cols-2 gap-4">
            {shots.map((s, i) => (
              <figure key={s.id} className="overflow-hidden rounded-2xl border border-stone-200 bg-white">
                {s.url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={s.url} alt={`Shot ${i + 1}`} className="aspect-[4/5] w-full object-cover" />
                ) : (
                  <div className="flex aspect-[4/5] items-center justify-center bg-gradient-to-br from-stone-100 to-rose-100 p-6 text-center text-sm text-stone-500">
                    {s.demo ? `Shot ${i + 1} appears here once the Gemini API key is added.` : `Shot ${i + 1} failed: ${s.error}`}
                  </div>
                )}
                {s.url && (
                  <figcaption className="flex justify-between px-4 py-3 text-sm">
                    <span>Shot {i + 1}</span>
                    <a href={s.url} download={`jewelry-creator-studio-shot-${i + 1}.png`} className="underline">
                      Download
                    </a>
                  </figcaption>
                )}
              </figure>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
