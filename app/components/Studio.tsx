"use client";

import { useEffect, useState } from "react";
import type { Brief } from "@/lib/brief";
import { PhotoPicker } from "./PhotoPicker";
import { shrinkVideo } from "@/lib/shrink-video";
import { ChipRow } from "./ChipRow";
import { ANGLES } from "@/lib/motion";
import { ShotCard, type Check, type Shot } from "./ShotCard";
import { VideoStudio } from "./VideoStudio";
import { VIDEO_SHOOTS } from "@/lib/packs";
import { createShoot, saveShot } from "@/lib/library";
import { PiecesEditor, newPiece, pieceReady, type PieceDraft } from "./PiecesEditor";


function Section({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-black/10 bg-white p-4 sm:p-6">
      <h2 className="flex items-center gap-3 font-display text-xl font-bold sm:text-2xl">
        <span
          className="flex h-9 w-9 items-center justify-center rounded-full bg-black font-sans text-sm font-black text-white"
        >
          {n}
        </span>
        {title}
      </h2>
      <div className="mt-5 space-y-5">{children}</div>
    </section>
  );
}

export function Studio() {
  const [pieces, setPieces] = useState<PieceDraft[]>(() => [newPiece()]);
  const [model, setModel] = useState<File[]>([]);
  const [consent, setConsent] = useState(false);
  const [modelMode, setModelMode] = useState<"photos" | "ai" | "none">("photos");
  const [modelDescription, setModelDescription] = useState("");
  const [sceneDescription, setSceneDescription] = useState("");
  const [refFiles, setRefFiles] = useState<File[]>([]);
  const [shrinking, setShrinking] = useState("");
  const [refLink, setRefLink] = useState("");
  const [outfit, setOutfit] = useState<File[]>([]);
  const [trendName, setTrendName] = useState(() => {
    if (typeof window === "undefined") return "";
    try {
      const n = localStorage.getItem("npb-apply-trend-name");
      if (n) localStorage.removeItem("npb-apply-trend-name");
      return n ?? "";
    } catch {
      return "";
    }
  });
  const [storyline, setStoryline] = useState(() => {
    // Arriving from Trends with "Make my version": the trend becomes the storyline.
    if (typeof window === "undefined") return "";
    try {
      const t = localStorage.getItem("npb-apply-trend");
      if (t) localStorage.removeItem("npb-apply-trend");
      return t ?? "";
    } catch {
      return "";
    }
  });
  const [aspect, setAspect] = useState<"4:5" | "1:1" | "9:16">("4:5");
  // Arriving from a trend: bring the banner into view (the page loads at the top).
  useEffect(() => {
    if (trendName) document.getElementById("studio")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [trendName]);
  const [makeMode, setMakeMode] = useState<"photos" | "video">(() => (trendName ? "video" : "photos"));
  const [count, setCount] = useState<1 | 2 | 4>(1);
  const [shootPass, setShootPass] = useState("");
  const [photoAngle, setPhotoAngle] = useState("auto");
  const [angleHelp, setAngleHelp] = useState<string | null>(null);
  const [musicMode, setMusicMode] = useState<"recommend" | "upload" | "none">("recommend");
  const [musicFiles, setMusicFiles] = useState<File[]>([]);
  const [musicRights, setMusicRights] = useState(false);

  const [brief, setBrief] = useState<Brief | null>(null);
  const [scale, setScale] = useState("");
  const [shots, setShots] = useState<Shot[][]>([]); // one list of versions per shot
  const [checks, setChecks] = useState<Record<string, Check | undefined>>({});
  const [reshooting, setReshooting] = useState<number | null>(null);
  const [shootId, setShootId] = useState<string | null>(null);
  const [saveNote, setSaveNote] = useState("");
  const [videoShot, setVideoShot] = useState<{ shot: Shot; n: number; pass?: string } | null>(null);
  const [demo, setDemo] = useState(false);
  const [busy, setBusy] = useState<"brief" | "shots" | null>(null);
  const [error, setError] = useState("");

  const inputsReady =
    pieces.every(pieceReady) &&
    (modelMode === "none" ||
      (modelMode === "photos" ? model.length > 0 && consent : modelDescription.trim().length > 10)) &&
    (musicMode !== "upload" || (musicFiles.length > 0 && musicRights));

  async function createBrief() {
    setBusy("brief");
    setError("");
    setShots([]);
    const form = new FormData();
    form.set("noModel", modelMode === "none" ? "1" : "");
    if (modelMode === "none") form.set("sceneDescription", sceneDescription);
    form.set(
      "pieces",
      JSON.stringify(
        pieces.map((p) =>
          p.type === "earring" && Number(p.lengthMm) > 0 && Number(p.widthMm) > 0
            ? { type: p.type, lengthMm: Number(p.lengthMm), widthMm: Number(p.widthMm), mismatched: Boolean(p.mismatched) }
            : { type: p.type, mismatched: p.type === "earring" ? Boolean(p.mismatched) : undefined },
        ),
      ),
    );
    form.set("referenceLink", refLink);
    form.set("storyline", storyline);
    if (refFiles[0]) form.set("reference", refFiles[0]);
    try {
      const res = await fetch("/api/brief", { method: "POST", body: form });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setBrief(json.brief);
      setScale(json.scale);
      if (json.note) setError(json.note);
      setDemo(json.demo);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(null);
    }
  }

  function shotForm(): FormData {
    const form = new FormData();
    pieces.forEach((p, i) => p.photos.slice(0, 4).forEach((f) => form.append(`product${i}`, f)));
    pieces.forEach((p, i) => p.description?.trim() && form.set(`description${i}`, p.description.trim()));
    form.set("types", JSON.stringify(pieces.map((p) => p.type)));
    form.set("mismatched", JSON.stringify(pieces.flatMap((p, i) => (p.mismatched ? [i] : []))));
    if (modelMode === "photos") model.forEach((f) => form.append("model", f));
    else if (modelMode === "ai") form.set("modelDescription", modelDescription);
    else {
      form.set("noModel", "1");
      form.set("sceneDescription", sceneDescription);
    }
    outfit.forEach((f) => form.append("outfit", f));
    form.set("brief", JSON.stringify(brief));
    form.set("scale", scale);
    form.set("aspect", aspect);
    form.set("count", String(count));
    form.set("angle", photoAngle);
    if (shootPass) form.set("pass", shootPass);
    return form;
  }

  /** Video mode: jewelry, model and outfit photos for a video made with no photo shoot first. */
  function videoForm(): FormData {
    const form = new FormData();
    pieces.forEach((p, i) => p.photos.slice(0, 4).forEach((f) => form.append(`product${i}`, f)));
    pieces.forEach((p, i) => p.description?.trim() && form.set(`description${i}`, p.description.trim()));
    form.set("types", JSON.stringify(pieces.map((p) => p.type)));
    form.set("mismatched", JSON.stringify(pieces.flatMap((p, i) => (p.mismatched ? [i] : []))));
    if (modelMode === "photos") model.slice(0, 2).forEach((f) => form.append("model", f));
    else if (modelMode === "ai") form.set("modelDescription", modelDescription);
    else {
      form.set("noModel", "1");
      form.set("sceneDescription", sceneDescription);
    }
    outfit.slice(0, 2).forEach((f) => form.append("outfit", f));
    return form;
  }

  async function postShots(form: FormData): Promise<{ shots: Shot[]; videoPass?: string }> {
    const res = await fetch("/api/generate", { method: "POST", body: form });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error);
    setDemo(json.demo);
    if (json.pass) setShootPass(json.pass);
    return { shots: json.shots, videoPass: json.videoPass };
  }

  /** Measures earring shots against the real size (single-earring shoots with a model only). */
  async function runScaleCheck(list: Shot[]) {
    const earrings = pieces.filter((p) => p.type === "earring");
    if (modelMode === "none" || earrings.length !== 1 || earrings[0].mismatched) return;
    const lengthMm = Number(earrings[0].lengthMm);
    if (!(lengthMm > 0)) return; // no size given (product link), nothing to check against
    await Promise.all(
      list
        .filter((s) => s.url)
        .map(async (s) => {
          const res = await fetch("/api/check", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ image: s.url, lengthMm }),
          });
          const result = (await res.json()) as Check;
          setChecks((c) => ({ ...c, [s.id]: result }));
        }),
    );
  }

  /** Saves real shots to the signed-in user's library; does nothing when signed out or in demo mode. */
  async function persist(list: Shot[], versionOf: (s: Shot) => number, revision?: string, existing?: string | null) {
    const real = list.filter((s) => s.url && !s.demo);
    if (!real.length || !brief) return;
    try {
      const id = existing ?? (await createShoot({ jewelryType: pieces[0].type, pieceCount: pieces.length, brief, scale }));
      if (!id) return;
      setShootId(id);
      await Promise.all(real.map((s) => saveShot(id, { url: s.url!, slot: s.slot, version: versionOf(s), revision })));
      setSaveNote("Saved to My shoots.");
    } catch (e) {
      setSaveNote(`Not saved: ${e instanceof Error ? e.message : "unknown error"}`);
    }
  }

  async function generate() {
    if (!brief) return;
    setBusy("shots");
    setError("");
    try {
      const form = shotForm();
      form.delete("pass"); // a new shoot is paid for, not regenerated
      const { shots: list } = await postShots(form);
      setShots(list.map((s) => [s]));
      window.dispatchEvent(new Event("jcs-credits-changed"));
      setVideoShot(null);
      setSaveNote("");
      void persist(list, () => 1, undefined, null);
      setChecks({});
      void runScaleCheck(list);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(null);
    }
  }

  async function regenerate(slot: number, revision: string) {
    setReshooting(slot);
    setError("");
    try {
      const form = shotForm();
      form.set("only", String(slot));
      if (revision.trim()) form.set("revision", revision.trim());
      const {
        shots: [shot],
      } = await postShots(form);
      const version = (shots[slot]?.length ?? 0) + 1;
      setShots((all) => all.map((versions, i) => (i === slot ? [...versions, shot] : versions)));
      void persist([shot], () => version, revision.trim() || undefined, shootId);
      void runScaleCheck([shot]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setReshooting(null);
    }
  }

  async function ideasFor(shot: Shot): Promise<string[]> {
    const res = await fetch("/api/revise", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image: shot.url, brief }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error);
    return json.ideas;
  }

  return (
    <div id="studio" className="scroll-mt-4 space-y-6">
      {trendName && (
        <div className="rounded-2xl border border-black bg-nwb-pink/40 p-4 text-sm">
          <div className="flex items-start justify-between gap-3">
            <p className="font-semibold">✨ Trend loaded: {trendName}</p>
            <button type="button" onClick={() => setTrendName("")} aria-label="Dismiss" className="text-stone-500">
              ×
            </button>
          </div>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-stone-700">
            <li>Add your jewelry in step 1 (and a model in step 2 if you like).</li>
            <li>The trend&apos;s shot plan is already in step 3, Storyline. Edit it if you want.</li>
            <li>Tap Create shot brief, then Make the video. Video is already selected.</li>
          </ol>
        </div>
      )}
      <Section n={1} title="The jewelry">
        <PiecesEditor pieces={pieces} onChange={setPieces} />
      </Section>

      <Section n={2} title="The model (optional)">
        <div className="grid w-full grid-cols-3 rounded-full border border-stone-300 p-1 text-sm sm:inline-grid sm:w-auto" role="tablist">
          {(
            [
              ["photos", "My photos"],
              ["ai", "AI model"],
              ["none", "No model"],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              role="tab"
              aria-selected={modelMode === mode}
              onClick={() => setModelMode(mode)}
              className={`whitespace-nowrap rounded-full px-3 py-1.5 text-center transition sm:px-4 ${modelMode === mode ? "bg-stone-900 text-white" : "text-stone-600"}`}
            >
              {label}
            </button>
          ))}
        </div>
        {modelMode === "none" ? (
          <label className="block text-sm font-medium">
            Describe the setting <span className="font-normal text-stone-500">(optional)</span>
            <textarea
              value={sceneDescription}
              onChange={(e) => setSceneDescription(e.target.value)}
              rows={3}
              maxLength={500}
              placeholder="e.g. on a vintage mirror tray with pearls and dried roses, soft morning light"
              className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 font-normal outline-none focus:border-stone-900"
            />
            <span className="mt-1 block text-xs font-normal text-stone-500">
              Jewelry only: still life, flat lay, on a stand or a styled surface. No person in the shot.
            </span>
          </label>
        ) : modelMode === "photos" ? (
          <>
            <PhotoPicker label="Model photos" hint="2–3 clear photos of the face, one in profile if possible. Any jewelry she is wearing in them is replaced with yours." max={3} files={model} onChange={setModel} />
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

      <Section n={3} title="Style and story (optional)">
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
          hint="One image, or a video up to 30 seconds (any size: big videos are shrunk for you). Uploads read best: social apps often block link previews."
          max={1}
          accept="image/*,video/*"
          files={refFiles}
          onChange={async (files) => {
            setRefFiles(files);
            const f = files[0];
            if (!f || !f.type.startsWith("video/")) return;
            try {
              const small = await shrinkVideo(f, (p) => setShrinking(`Shrinking your video so it uploads… ${Math.round(p * 100)}%`));
              setRefFiles((now) => (now[0] === f ? [small] : now));
              setShrinking("");
            } catch (e) {
              setRefFiles([]);
              setShrinking(e instanceof Error ? e.message : "Couldn't shrink the video.");
            }
          }}
        />
        {shrinking && <p className="-mt-2 text-xs text-stone-600">{shrinking}</p>}
        <PhotoPicker
          label="Outfit, optional: clothes or shoes"
          hint={
            modelMode === "none"
              ? "Up to 4 photos. With no model, they're styled into the scene next to the jewelry."
              : "Up to 4 photos of a top, dress, jacket or shoes. The model wears them in the shots."
          }
          max={4}
          files={outfit}
          onChange={setOutfit}
        />
        <label className="block text-sm font-medium">
          Storyline for the video <span className="font-normal text-stone-500">(optional with a reference, or use it on its own)</span>
          {trendName && storyline.startsWith("Recreate the") && (
            <span className="mt-1 block w-fit rounded-full bg-nwb-pink px-3 py-1 text-xs font-medium">✨ Filled in from the trend: {trendName}</span>
          )}
          <textarea
            value={storyline}
            onChange={(e) => setStoryline(e.target.value)}
            rows={storyline.length > 200 ? 6 : 3}
            maxLength={1000}
            placeholder={`e.g. She steps out of the shade into golden-hour light and the ${pieces[0].type} catches the sun.`}
            className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 font-normal outline-none focus:border-stone-900"
          />
        </label>
      </Section>

      <Section n={4} title="Music (optional, for videos only)">
        <div className="grid w-full grid-cols-3 rounded-full border border-stone-300 p-1 text-sm sm:inline-grid sm:w-auto" role="tablist">
          {(
            [
              ["recommend", "Recommend"],
              ["upload", "My track"],
              ["none", "No music"],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              role="tab"
              aria-selected={musicMode === mode}
              onClick={() => setMusicMode(mode)}
              className={`whitespace-nowrap rounded-full px-3 py-1.5 text-center transition sm:px-4 ${musicMode === mode ? "bg-stone-900 text-white" : "text-stone-600"}`}
            >
              {label}
            </button>
          ))}
        </div>
        {musicMode === "recommend" && (
          <p className="text-sm text-stone-600">
            Skip this if you only want photos. For videos, the shot brief suggests a style, tempo and tracks that match the mood.
          </p>
        )}
        {musicMode === "upload" && (
          <>
            <PhotoPicker
              label="Audio file"
              hint="MP3, WAV or M4A. The first 5 seconds are used, or the part you pick when the video is made."
              max={1}
              accept="audio/*"
              files={musicFiles}
              onChange={setMusicFiles}
            />
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" checked={musicRights} onChange={(e) => setMusicRights(e.target.checked)} className="mt-1" />
              <span>I own this track or have the rights to use it.</span>
            </label>
          </>
        )}
        {musicMode === "none" && (
          <p className="text-sm text-stone-600">
            Export without music, for example to add a trending sound inside Instagram.
          </p>
        )}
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
        {!inputsReady && <span className="text-xs text-stone-500">Fill in the sections above to continue.</span>}
      </div>

      {error && <p className="rounded-lg bg-stone-100 px-4 py-3 text-sm text-stone-900 border border-stone-300">{error}</p>}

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
            {musicMode === "recommend" && brief.music && (
              <div className="sm:col-span-2">
                <dt className="text-xs uppercase tracking-wide text-stone-500">music</dt>
                <dd>
                  {brief.music.style}, {brief.music.bpm} BPM. Try:{" "}
                  {brief.music.search.map((q, i) => (
                    <span key={q}>
                      {i > 0 && ", "}
                      <a
                        href={`https://pixabay.com/music/search/${encodeURIComponent(q)}/`}
                        target="_blank"
                        rel="noreferrer"
                        className="underline"
                      >
                        {q}
                      </a>
                    </span>
                  ))}
                </dd>
              </div>
            )}
            {musicMode === "upload" && musicFiles[0] && (
              <div className="sm:col-span-2">
                <dt className="text-xs uppercase tracking-wide text-stone-500">music</dt>
                <dd>{musicFiles[0].name}</dd>
              </div>
            )}
            <div className="sm:col-span-2">
              <dt className="text-xs uppercase tracking-wide text-stone-500">scale</dt>
              <dd>{scale}</dd>
            </div>
          </dl>
          <div className="mt-6 flex flex-wrap items-center gap-3 text-sm">
            <span className="font-medium">Make</span>
            <div className="grid w-full grid-cols-2 rounded-full border border-stone-300 p-1 text-xs sm:inline-grid sm:w-auto" role="tablist">
              {(
                [
                  ["photos", "Photos"],
                  ["video", "Video"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={makeMode === value}
                  onClick={() => setMakeMode(value)}
                  className={`whitespace-nowrap rounded-full px-4 py-1 text-center ${makeMode === value ? "bg-black text-white" : "text-stone-600"}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {makeMode === "photos" ? (
            <>
              <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
                <span className="font-medium">How many</span>
                <div className="grid grid-cols-3 rounded-full border border-stone-300 p-1 text-xs" role="tablist">
                  {([1, 2, 4] as const).map((n) => (
                    <button
                      key={n}
                      type="button"
                      role="tab"
                      aria-selected={count === n}
                      onClick={() => setCount(n)}
                      className={`rounded-full px-4 py-1 ${count === n ? "bg-black text-white" : "text-stone-600"}`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
                <span className="font-medium">Photo size</span>
                <div className="grid w-full grid-cols-3 rounded-full border border-stone-300 p-1 text-xs sm:inline-grid sm:w-auto" role="tablist">
                  {(
                    [
                      ["4:5", "4:5 Feed"],
                      ["1:1", "1:1 Square"],
                      ["9:16", "9:16 Reel"],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      role="tab"
                      aria-selected={aspect === value}
                      onClick={() => setAspect(value)}
                      className={`whitespace-nowrap rounded-full px-2 py-1 text-center sm:px-3 ${aspect === value ? "bg-black text-white" : "text-stone-600"}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <ChipRow
                title="Camera angle"
                items={ANGLES.map((a) => (a.id === "auto" ? { ...a, help: "Each photo gets a different angle, for variety." } : { ...a, help: `${a.help} Used for every photo.` }))}
                value={photoAngle}
                onChange={setPhotoAngle}
                help={angleHelp}
                setHelp={setAngleHelp}
              />
            </>
          ) : (
            <p className="mt-3 text-xs text-stone-500">
              Made straight from your jewelry photos, with no photo shoot first. A video is {VIDEO_SHOOTS} shoots. Changing one scene after that is 1 shoot.
            </p>
          )}
          {makeMode === "photos" && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={generate}
            className="mt-4 rounded-full bg-stone-900 px-6 py-3 text-sm font-medium text-white transition hover:bg-stone-700 disabled:opacity-40"
          >
            {busy === "shots"
              ? `Shooting ${count} ${count === 1 ? "photo" : "photos"}… (about 30 seconds)`
              : `Generate ${count} ${count === 1 ? "photo" : "photos"} (1 shoot)`}
          </button>
          )}
        </section>
      )}

      {shots.length > 0 && (
        <section>
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-lg font-semibold">Shots</h2>
            {saveNote && <span className="text-xs text-stone-500">{saveNote}</span>}
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {shots.map((versions, i) => (
              <ShotCard
                key={versions[0].id}
                n={i + 1}
                versions={versions}
                checks={checks}
                busy={reshooting === i}
                disabled={busy !== null || reshooting !== null}
                onRegenerate={(revision) => regenerate(i, revision)}
                onIdeas={ideasFor}
                onVideo={(shot) => setVideoShot({ shot, n: i + 1 })}
                isVideoShot={videoShot?.n === i + 1}
                aspect={aspect}
              />
            ))}
          </div>
        </section>
      )}

      {makeMode === "video" && brief && (
        <VideoStudio
          key={`direct-${JSON.stringify(brief).length}`}
          shot={null}
          directForm={videoForm}
          types={pieces.map((p) => p.type)}
          noModel={modelMode === "none"}
          modelDescription={modelMode === "ai" ? modelDescription : undefined}
          brief={brief}
          storyline={storyline}
          reference={refFiles[0] ?? null}
          trendName={trendName || undefined}
          musicMode={musicMode}
          musicFile={musicMode === "upload" ? (musicFiles[0] ?? null) : null}
        />
      )}

      {makeMode === "photos" && videoShot && brief && (
        <VideoStudio
          key={videoShot.shot.id}
          shot={{ url: videoShot.shot.url, n: videoShot.n }}
          types={pieces.map((p) => p.type)}
          noModel={modelMode === "none"}
          modelDescription={modelMode === "ai" ? modelDescription : undefined}
          pass={videoShot.pass}
          brief={brief}
          storyline={storyline}
          musicMode={musicMode}
          musicFile={musicMode === "upload" ? (musicFiles[0] ?? null) : null}
        />
      )}
    </div>
  );
}
