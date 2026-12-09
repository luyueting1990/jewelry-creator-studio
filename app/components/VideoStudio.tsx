"use client";

import { useEffect, useRef, useState } from "react";
import type { Brief, JewelryType } from "@/lib/brief";
import { exportVideo, type Resolution } from "@/lib/export-video";
import { PhotoPicker } from "./PhotoPicker";
import { INCLUDED_REGENERATIONS } from "./ShotCard";
import { ChipRow } from "./ChipRow";
import { useOwner } from "./useOwner";
import { ANGLES, MOTIONS, MOVES } from "@/lib/motion";

type Version = { id: string; status: "processing" | "done" | "failed"; url: string | null; demo: boolean; error?: string; revision?: string; concept?: string };

type Props = {
  /** The shot to animate, or null in video mode (made straight from the jewelry photos). */
  shot: { url: string | null; n: number } | null;
  /** Video mode: builds the form with the jewelry, model and outfit photos. */
  directForm?: () => FormData;
  brief: Brief;
  storyline: string;
  musicMode: "recommend" | "upload" | "none";
  musicFile: File | null;
  /** Receipt that this frame's video is already paid (video mode). */
  pass?: string;
  types: JewelryType[];
  noModel: boolean;
  modelDescription?: string;
};

type Plan = { concept: string; shots: { prompt: string; seconds: number }[] };

const IDEAS = ["Slower push-in", "More sparkle on the jewelry", "Warmer golden light", "Model turns her head slowly"];

export function VideoStudio({ shot, directForm, brief, storyline, musicMode, musicFile, pass: paidPass, types, noModel, modelDescription }: Props) {
  const [versions, setVersions] = useState<Version[]>([]);
  const [view, setView] = useState(0);
  const [making, setMaking] = useState(false);
  const [motion, setMotion] = useState<string>(brief.camera && brief.camera !== "static" ? "ref" : "director");
  const [pass, setPass] = useState(paidPass ?? "");
  const [help, setHelp] = useState<string | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [planning, setPlanning] = useState(false);
  const [angle, setAngle] = useState("auto");
  const [seconds, setSeconds] = useState<5 | 8>(8);
  const [move, setMove] = useState("auto");
  const [revision, setRevision] = useState("");
  const [resolution, setResolution] = useState<Resolution>("2k");
  const [track, setTrack] = useState<File[]>(musicFile ? [musicFile] : []);
  const [musicStart, setMusicStart] = useState(0);
  const [exporting, setExporting] = useState<number | null>(null);
  const [download, setDownload] = useState<{ url: string; name: string } | null>(null);
  const [error, setError] = useState("");
  const timers = useRef<number[]>([]);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  useEffect(() => () => {
    if (download) URL.revokeObjectURL(download.url);
  }, [download]);

  const current = versions[view];
  const busy = versions.some((v) => v.status === "processing");
  const owner = useOwner();
  const left = owner ? Infinity : INCLUDED_REGENERATIONS + 1 - versions.length;

  function poll(id: string) {
    const tick = async () => {
      const res = await fetch(`/api/video/${encodeURIComponent(id)}`);
      const json = await res.json();
      if (json.status === "processing") {
        timers.current.push(window.setTimeout(tick, 4000));
        return;
      }
      setVersions((all) => all.map((v) => (v.id === id ? { ...v, ...json } : v)));
    };
    timers.current.push(window.setTimeout(tick, 2000));
  }

  /** Free step: the AI writes the mini movie's idea and shots, which the user can edit before filming. */
  async function makePlan() {
    setPlanning(true);
    setError("");
    try {
      const res = await fetch("/api/video/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ brief, types, noModel, seconds, storyline: storyline || undefined, image: shot?.url ?? undefined, model: modelDescription || undefined }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setPlan(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't plan it.");
    } finally {
      setPlanning(false);
    }
  }

  const usesPlan = motion === "director" || motion === "ref";

  async function make(rev: string) {
    if (making) return;
    setMaking(true);
    setError("");
    setDownload(null);
    try {
      let res: Response;
      if (directForm) {
        const form = directForm();
        form.set("brief", JSON.stringify(brief));
        form.set("storyline", storyline);
        form.set("motion", motion);
        form.set("angle", angle);
        form.set("seconds", String(seconds));
        if (usesPlan && plan) form.set("plan", JSON.stringify(plan));
        form.set("move", move);
        if (rev) form.set("revision", rev);
        if (pass) form.set("pass", pass);
        res = await fetch("/api/video/direct", { method: "POST", body: form });
      } else {
        res = await fetch("/api/video", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ image: shot?.url ?? "data:image/png;base64,", brief, storyline: storyline || undefined, revision: rev || undefined, motion, angle, move, seconds, plan: usesPlan && plan ? plan : undefined, pass: pass || undefined }),
        });
      }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      if (json.pass) setPass(json.pass);
      const v: Version = { id: json.id, status: "processing", url: null, demo: json.demo, revision: rev || undefined, concept: json.concept };
      setVersions((all) => {
        setView(all.length);
        return [...all, v];
      });
      setRevision("");
      window.dispatchEvent(new Event("jcs-credits-changed"));
      poll(json.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't start the video.");
    } finally {
      setMaking(false);
    }
  }

  /** Saves the video as it came from the AI (works on phones; no re-encoding). */
  async function saveOriginal() {
    if (!current?.url) return;
    setError("");
    try {
      const blob = await fetch(current.url).then((r) => {
        if (!r.ok) throw new Error(`download failed (${r.status})`);
        return r.blob();
      });
      const name = `never-post-boring-video-v${view + 1}.mp4`;
      const file = new File([blob], name, { type: "video/mp4" });
      if (window.matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file] });
          return;
        } catch (e) {
          if ((e as Error).name === "AbortError") return;
        }
      }
      setDownload({ url: URL.createObjectURL(blob), name });
    } catch (e) {
      setError(`Couldn't save the video: ${e instanceof Error ? e.message : "unknown error"}`);
    }
  }

  async function exportCurrent() {
    if (!current?.url) return;
    setError("");
    setExporting(0);
    try {
      const blob = await exportVideo(current.url, {
        resolution,
        seconds,
        music: musicMode === "none" ? null : track[0] ?? null,
        musicStart,
        onProgress: (p) => setExporting(Math.round(p * 100)),
      });
      setDownload({ url: URL.createObjectURL(blob), name: `never-post-boring-video-v${view + 1}-${resolution}.mp4` });
    } catch (e) {
      setError(
        `Export failed${e instanceof Error && e.message ? `: ${e.message}` : ""}. Phones often run out of memory for 2K/4K; use Save video, or export on a computer.`,
      );
    } finally {
      setExporting(null);
    }
  }

  return (
    <section className="rounded-2xl border border-black/10 bg-white p-4 sm:p-6">
      <h2 className="flex items-center gap-3 font-display text-2xl font-bold">
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-black font-sans text-sm font-black text-white">▶</span>
        {shot ? `Video from shot ${shot.n}` : "Your video"}
      </h2>
      <p className="mt-2 text-sm text-stone-600">Vertical 9:16 MP4 for Reels, 30 fps. Versions preview here; save the one you like.</p>
      <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
        <span className="font-medium">Length</span>
        <div className="grid grid-cols-2 rounded-full border border-stone-300 p-1 text-xs" role="tablist">
          {([5, 8] as const).map((n) => (
            <button
              key={n}
              type="button"
              role="tab"
              aria-selected={seconds === n}
              onClick={() => setSeconds(n)}
              className={`rounded-full px-4 py-1 ${seconds === n ? "bg-black text-white" : "text-stone-600"}`}
            >
              {n} sec
            </button>
          ))}
        </div>
      </div>

      <p className="mt-3 text-sm text-stone-700">
        {motion === "ref"
          ? "✨ The AI copies your reference: its moves, cuts and pacing, with your jewelry."
          : motion === "director"
            ? "✨ The AI directs a mini movie for you: 3 or 4 creative shots with quick cuts."
            : `Style: ${MOTIONS.find((m) => m.id === motion)?.label}`}
      </p>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-xs text-stone-500 underline">Advanced: choose the style and camera yourself</summary>
        <ChipRow title="Motion style" items={MOTIONS} value={motion} onChange={setMotion} help={help} setHelp={setHelp} />
        <ChipRow title="Camera angle" items={ANGLES} value={angle} onChange={setAngle} help={help} setHelp={setHelp} />
        <ChipRow title="Camera move" items={MOVES} value={move} onChange={setMove} help={help} setHelp={setHelp} />
      </details>
      

      {usesPlan && (
        <div className="mt-5 rounded-2xl border border-black/10 bg-stone-50 p-4">
          {!plan ? (
            <>
              <p className="text-sm text-stone-700">First the AI writes your mini movie: the idea and each shot. It&apos;s free, and you can edit it before filming.</p>
              <button
                type="button"
                onClick={makePlan}
                disabled={planning}
                className="mt-3 rounded-full bg-black px-6 py-3 text-sm font-medium text-white disabled:opacity-60"
              >
                {planning ? "Writing the plan… (about 10 seconds)" : "✨ Plan my mini movie (free)"}
              </button>
            </>
          ) : (
            <>
              <p className="text-xs uppercase tracking-wide text-stone-500">Your mini movie</p>
              <input
                value={plan.concept}
                onChange={(e) => setPlan({ ...plan, concept: e.target.value })}
                className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm font-medium outline-none focus:border-black"
              />
              <ol className="mt-3 space-y-2">
                {plan.shots.map((x, i) => (
                  <li key={i} className="text-sm">
                    <span className="text-xs font-medium text-stone-500">
                      Shot {i + 1} · {x.seconds}s
                    </span>
                    <textarea
                      value={x.prompt}
                      onChange={(e) => setPlan({ ...plan, shots: plan.shots.map((y, j) => (j === i ? { ...y, prompt: e.target.value } : y)) })}
                      rows={3}
                      className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-black"
                    />
                  </li>
                ))}
              </ol>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => make("")}
                  disabled={making || busy}
                  className="rounded-full bg-black px-6 py-3 text-sm font-medium text-white disabled:opacity-60"
                >
                  {making ? "Filming… about 2 minutes, keep this page open" : versions.length ? "🎬 Film this plan" : "🎬 Film it (1 shoot)"}
                </button>
                <button type="button" onClick={makePlan} disabled={planning} className="rounded-full border border-stone-300 px-4 py-2 text-xs disabled:opacity-50">
                  {planning ? "Thinking…" : "New idea"}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {versions.length === 0 ? (
        !usesPlan && (
          <button
            type="button"
            onClick={() => make("")}
            disabled={making}
            className="mt-5 rounded-full bg-black px-6 py-3 text-sm font-medium text-white disabled:opacity-60"
          >
            {making ? "Filming… about 2 minutes, keep this page open" : "Make the video"}
          </button>
        )
      ) : (
        <div className="mt-5 grid gap-6 sm:grid-cols-[minmax(0,240px)_1fr]">
          <div className="space-y-2">
            <div className="flex aspect-[9/16] items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-nwb-sky/40 to-nwb-lilac/40 text-center text-sm text-stone-600">
              {current?.status === "processing" && "Filming… about 1–2 minutes"}
              {current?.status === "failed" && `Failed: ${current.error}`}
              {current?.status === "done" &&
                (current.url ? (
                  <video src={current.url} controls loop playsInline className="h-full w-full object-cover" />
                ) : (
                  <span className="p-4">Version {view + 1} plays here once video is turned on.</span>
                ))}
            </div>
            <div className="flex items-center justify-center gap-2 text-sm text-stone-500">
              <button type="button" onClick={() => setView(Math.max(0, view - 1))} disabled={view === 0} className="px-2 disabled:opacity-30" aria-label="Previous version">
                ‹
              </button>
              v{view + 1}/{versions.length}
              <button type="button" onClick={() => setView(Math.min(versions.length - 1, view + 1))} disabled={view === versions.length - 1} className="px-2 disabled:opacity-30" aria-label="Next version">
                ›
              </button>
            </div>
            {current?.concept && <p className="text-center text-xs font-medium text-stone-700">✨ {current.concept}</p>}
            {current?.revision && <p className="text-center text-xs text-stone-500">“{current.revision}”</p>}
          </div>

          <div className="space-y-5 text-sm">
            <div className="space-y-2">
              <p className="font-medium">Revise</p>
              <div className="flex flex-wrap gap-2">
                {IDEAS.map((idea) => (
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
              <div className="flex gap-2">
                <input
                  value={revision}
                  onChange={(e) => setRevision(e.target.value)}
                  maxLength={300}
                  placeholder="What should change?"
                  className="min-w-0 flex-1 rounded-lg border border-stone-300 px-3 py-1.5 text-xs outline-none focus:border-black"
                />
                <button
                  type="button"
                  onClick={() => make(revision)}
                  disabled={busy || making || left <= 0}
                  className="rounded-full bg-black px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40"
                >
                  {making ? "Filming…" : "Regenerate"}
                </button>
              </div>
              <p className="text-xs text-stone-500">
                {owner ? "Unlimited remakes (owner)." : left > 0 ? `${left} of ${INCLUDED_REGENERATIONS} video regenerations left.` : "No regenerations left on Basic. Plans add more."}
              </p>
            </div>

            {musicMode !== "none" && (
              <div className="space-y-2">
                <p className="font-medium">Music</p>
                <PhotoPicker
                  label={musicMode === "recommend" ? "Add the track you picked (optional)" : "Your track"}
                  hint={`The music is trimmed to ${seconds} seconds and fades out at the end.`}
                  max={1}
                  accept="audio/*"
                  files={track}
                  onChange={setTrack}
                />
                {track[0] && (
                  <label className="block text-xs">
                    Start the music at {musicStart}s
                    <input type="range" min={0} max={60} value={musicStart} onChange={(e) => setMusicStart(Number(e.target.value))} className="mt-1 w-full" />
                  </label>
                )}
              </div>
            )}

            <div className="space-y-2">
              <p className="font-medium">Save</p>
              <button
                type="button"
                onClick={saveOriginal}
                disabled={!current?.url}
                className="rounded-full bg-black px-4 py-2 text-xs font-medium text-white disabled:opacity-40"
              >
                Save video
              </button>
              <p className="text-xs text-stone-500">On a phone, choose Save Video to put it in Photos.</p>
              <p className="pt-2 font-medium">Export in 2K or 4K, with music</p>
              <div className="inline-flex rounded-full border border-stone-300 p-1 text-xs" role="tablist">
                {(["2k", "4k"] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    role="tab"
                    aria-selected={resolution === r}
                    onClick={() => setResolution(r)}
                    className={`rounded-full px-3 py-1 ${resolution === r ? "bg-black text-white" : "text-stone-600"}`}
                  >
                    {r.toUpperCase()}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={exportCurrent}
                  disabled={!current?.url || exporting !== null}
                  className="rounded-full bg-nwb-cobalt px-4 py-2 text-xs font-medium text-white disabled:opacity-40"
                >
                  {exporting !== null ? `Exporting… ${exporting}%` : `Export MP4 (${resolution.toUpperCase()})`}
                </button>
                {download && (
                  <a href={download.url} download={download.name} className="text-xs underline">
                    Download {download.name}
                  </a>
                )}
              </div>
              <p className="text-xs text-stone-500">Runs in your browser and works best on a computer; 4K takes a minute or two.</p>
            </div>
          </div>
        </div>
      )}
      {error && <p className="mt-4 rounded-lg border border-stone-300 bg-stone-100 px-4 py-3 text-sm">{error}</p>}
    </section>
  );
}
