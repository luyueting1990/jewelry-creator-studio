"use client";

import { useEffect, useRef, useState } from "react";
import { hasVideoReference, type Brief, type JewelryType } from "@/lib/brief";
import { cameraClip, type CameraView } from "@/lib/camera-clip";
import { CAMERA_MOVES, aboutCamera, cameraMove, changeMove, type CameraMove } from "@/lib/camera-move";
import { exportVideo, joinShots, type FilmPiece, type Resolution } from "@/lib/export-video";
import { LOOKS } from "@/lib/looks";
import { createShoot, saveShot } from "@/lib/library";
import { PhotoPicker } from "./PhotoPicker";
import { ChipRow } from "./ChipRow";
import { useOwner } from "./useOwner";
import { VIDEO_SHOOTS, refilmShoots, shoots } from "@/lib/packs";
import { ANGLES, MOTIONS, MOVES } from "@/lib/motion";
import { parseReelPrompt } from "@/lib/reel-prompt";
import { MAX_MOTION, plainMotion } from "@/lib/motion-prompt";
import { mentions, plainText, renameMentions, unknownMentions } from "@/lib/help-photos";
import { HelpPhotos, type HelpPhoto } from "./HelpPhotos";
import { ColorVibe, type PickedVibe } from "./ColorVibe";
import { OwnPictures, type OwnPicture, type PictureSlot } from "./OwnPictures";
import { STRENGTHS, cubeFile, vibeChange, vibeWords } from "@/lib/color-vibe";
import { readColors, type Stretch } from "@/lib/read-colors";
import { filmTimes, type Problem } from "@/lib/one-run";
import { CHANGE_SECONDS, findChange, type Stage } from "@/lib/change";
import { namedParts, partLabel, withoutPart } from "@/lib/which-part";
import { frameFrom, framePartner, namesJewelry, nobodyIn } from "@/lib/who";
import { MAX_NOTE, drawFrom, type PictureChange } from "@/lib/change-pictures";
import { movesForPlan, nudgeToMatch, sharedFrame, shotStarts, type MovePoint, type ReelMeasure } from "@/lib/reel-motion";
import { addNote, readNotes, saveNotes } from "@/lib/reel-notes";
import { grabMoment, measureVideo, watchReel } from "@/lib/watch-reel";
import { deleteOwnFormat, formatsFor, readOwnFormats, saveOwnFormat, type Format } from "@/lib/formats";

type Version = { id: string; status: "processing" | "done" | "failed"; url: string | null; demo: boolean; error?: string; revision?: string; concept?: string; /** Length in seconds, when it follows a Reel's own timing. */ length?: number; /** What the check still sees after its own fix. */ note?: string; /** The same film with other colors: free. */ recolored?: boolean; /** What it was cut from, so a part or the colors can be changed later. */ cut?: Cut };

type Props = {
  /** The shot to animate, or null in video mode (made straight from the jewelry photos). */
  shot: { url: string | null; n: number } | null;
  /** Video mode: builds the form with the jewelry, model and outfit photos. */
  directForm?: () => FormData;
  brief: Brief;
  storyline: string;
  /** The trend picked on the Trends page, shown so the user can see the plan follows it. */
  trendName?: string;
  musicMode: "recommend" | "upload" | "none";
  musicFile: File | null;
  /** Receipt that this frame's video is already paid (video mode). */
  pass?: string;
  types: JewelryType[];
  noModel: boolean;
  modelDescription?: string;
  /** The uploaded reference Reel (video mode): read into an editable prompt the video is made from. */
  reference?: File | null;
};

type Still = {
  image: string | null;
  blob: Blob | null;
  warning: string;
  busy: boolean;
  error?: string;
  /** The approved end frame: the clip moves from start to end, so her face is never invented. */
  end?: { image: string; blob: Blob } | null;
  /** Halfway through a transformation, only when the scene's own text asks for one. */
  mid?: { image: string; blob: Blob } | null;
  /** Its animated clip, kept so only redone stills are animated again. */
  clip?: string;
  /** The brand's real piece is in this picture, kept as it is: what the camera needs to film it without drawing it again. */
  camera?: CameraView;
};

/** Shrinks a still to a ~1080-wide JPEG so it fits in requests. */
async function toJpeg(dataUrl: string, width = 1080, quality = 0.9): Promise<{ url: string; blob: Blob }> {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const scale = Math.min(1, width / img.naturalWidth);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("Couldn't read the still"))), "image/jpeg", quality));
  return { url: canvas.toDataURL("image/jpeg", quality), blob };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** motion: how the shot moves when it is filmed; the user sees and can change it next to the still. */
type PlanShot = { prompt: string; seconds: number; motion?: string; /** Who moves: only the camera (the picture stays exactly as it is) or everything, filmed by AI. Left out, the app decides. */ by?: "camera" | "film"; /** How the camera moves, when the user picked it. */ move?: CameraMove; /** Its length in the Reel, when a transformation needed a little more time. */ reel?: number };
/** One scene of the finished video; `colorOf` is the film whose colors it must keep after a revision. */
type CutPiece = FilmPiece & { colorOf?: { url: string; from: number; seconds: number } };
/** Everything a finished video was cut from. The rest of a video stays exactly the same when one part of it is revised. */
type Cut = { files: Map<string, Blob>; pieces: CutPiece[]; moves: MovePoint[][]; vibe: PickedVibe | null; shots: PlanShot[]; stills: Still[] };
type Plan = { concept: string; shots: PlanShot[]; /** Shots timed by the user's own prompt: cut to exactly these lengths. */ exact?: boolean };

/** The name of a clip in which only the camera moves. */
const CAMERA = "camera-";

/**
 * Whether only the camera moves in a scene. Filming draws everything again, the jewelry too, so a picture with the real
 * piece is not filmed unless the user asks for it. A transformation, or a scene that goes on in the frame of another, needs filming.
 */
function byCamera(i: number, shots: PlanShot[], list: Still[]): boolean {
  const x = shots[i];
  if (findChange(x.prompt)) return false;
  return x.by ? x.by === "camera" : Boolean(list[i]?.camera) && framePartner(shots.map((q) => plainText(q.prompt)), i) < 0;
}

/** How the camera moves in a scene: as the user picked, or as the scene's own text says. */
const moveOf = (x: PlanShot): CameraMove => x.move ?? cameraMove(`${plainText(x.prompt)} ${plainText(x.motion ?? "")}`);

const IDEAS = ["Slower push-in", "More sparkle on the jewelry", "Warmer golden light", "Model turns her head slowly"];

export function VideoStudio({ shot, directForm, brief, storyline, trendName, musicMode, musicFile, pass: paidPass, types, noModel, modelDescription, reference }: Props) {
  const [versions, setVersions] = useState<Version[]>([]);
  const [view, setView] = useState(0);
  const [making, setMaking] = useState(false);
  const [motion, setMotion] = useState<string>(hasVideoReference(brief) ? "ref" : "director");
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
  const [look, setLook] = useState("brief");
  const [stills, setStills] = useState<Still[] | null>(null);
  const [cutting, setCutting] = useState("");
  const [saved, setSaved] = useState("");
  // Reel flow: read the uploaded Reel → editable prompt → the video is made from the user's edited version.
  const hasReel = Boolean(directForm && reference && reference.type.startsWith("video/"));
  // Saved formats can also be used without a Reel: picking one opens the same prompt panel.
  const [formatOpen, setFormatOpen] = useState(false);
  const reelMode = hasReel || (Boolean(directForm) && formatOpen);
  const [ownFormats, setOwnFormats] = useState<Format[]>([]);
  useEffect(() => setOwnFormats(readOwnFormats()), []);
  const formats = formatsFor(types, ownFormats);
  const [formatName, setFormatName] = useState<string | null>(null);
  const [reelPrompt, setReelPrompt] = useState("");
  // The Reel's prompt options (shot for shot, short hook); edits are kept per option while switching.
  const [reelOptions, setReelOptions] = useState<{ id: string; label: string; hint: string; prompt: string }[]>([]);
  const [reelChoice, setReelChoice] = useState("");
  const [reading, setReading] = useState(false);
  const [generate, setGenerate] = useState<"" | "stills" | "film">("");
  const [writingMotion, setWritingMotion] = useState(false);
  // What the browser measured in the Reel: its real cuts and how the camera moves around them.
  const [measured, setMeasured] = useState<ReelMeasure | null>(null);
  const [readStep, setReadStep] = useState("");
  // "Make my video" goes straight from the prompt to the finished film; the other button stops at the pictures.
  const [straight, setStraight] = useState(false);
  const [notes, setNotes] = useState<string[]>([]);
  useEffect(() => setNotes(readNotes()), []);
  // Optional reference photos (a place, a flower, a prop), used only in the scenes that mention them.
  const [helpPhotos, setHelpPhotos] = useState<HelpPhoto[]>([]);
  // Pictures the user already has, by place: "0" is the start of scene 1, "1-middle" and "1-after" the change in scene 2.
  const [own, setOwn] = useState<Record<string, OwnPicture>>({});
  // Optional second video or photo: only its light and colors are given to the finished video.
  const [vibe, setVibe] = useState<PickedVibe | null>(null);
  // The scenes tapped under "Something wrong?"; empty means the text says it, or the app finds it.
  const [picked, setPicked] = useState<number[]>([]);
  // The app found that a revision needs more than one scene, so it waits for the user to agree to the price.
  const [askPrice, setAskPrice] = useState(false);
  // "What should change?" under the pictures, before anything is filmed.
  const [pictureNote, setPictureNote] = useState("");
  const [changing, setChanging] = useState("");
  const [changed, setChanged] = useState("");
  const promptBox = useRef<HTMLTextAreaElement | null>(null);
  const lastShot = useRef(0); // the shot box the user typed in last
  const timers = useRef<number[]>([]);
  // The shoot in My shoots that this film's stills, clips and Reel are saved into as each is made,
  // so a closed or sleeping tab never loses work that was already paid for.
  const shootRef = useRef<Promise<string | null> | null>(null);
  function currentShoot(): Promise<string | null> {
    if (!shootRef.current) {
      shootRef.current = createShoot({ jewelryType: types[0] ?? "earring", pieceCount: types.length, brief, scale: "reel" }).catch(() => null);
    }
    return shootRef.current;
  }
  const savedVersions = useRef<Record<number, number>>({});
  /** Saves one still or clip into the current shoot, quietly (signed-out users simply skip it). A remade picture is a new version, so the old one stays. */
  function keep(slot: number, item: { blob?: Blob | null; url?: string }, revision?: string) {
    const version = (savedVersions.current[slot] = (savedVersions.current[slot] ?? 0) + 1);
    void (async () => {
      const id = await currentShoot();
      if (!id) return;
      const blob = item.blob ?? (item.url ? await fetch(item.url).then((r) => r.blob()) : null);
      if (blob) await saveShot(id, { blob, slot, version, revision });
    })().catch((e) => console.warn("Couldn't save to My shoots:", e));
  }

  /** Every picture is saved the moment it exists, also the halfway and finished ones: they are paid for, and a tab can close at any time. */
  function keepPicture(i: number, picture: { blob: Blob | null }, stage?: Stage) {
    if (!picture.blob) return;
    if (stage === "middle") keep(50 + i * 2, picture, `Scene ${i + 1}, halfway`);
    else if (stage === "after") keep(51 + i * 2, picture, `Scene ${i + 1}, end`);
    else keep(i + 1, picture, `Scene ${i + 1}`);
  }

  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  useEffect(() => () => {
    if (download) URL.revokeObjectURL(download.url);
  }, [download]);

  const current = versions[view];
  const cut = current?.cut ?? null;
  const busy = versions.some((v) => v.status === "processing");
  const owner = useOwner();

  /** The film really failed: its shoots go back to the account. */
  async function refund(id: string, ticket?: string): Promise<boolean> {
    if (!ticket) return false;
    const res = await fetch("/api/video/refund", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, ticket }) }).catch(() => null);
    const json = (await res?.json().catch(() => null)) as { refunded?: boolean } | null;
    window.dispatchEvent(new Event("jcs-credits-changed"));
    return Boolean(json?.refunded);
  }

  function poll(id: string, ticket?: string) {
    const tick = async () => {
      const res = await fetch(`/api/video/${encodeURIComponent(id)}`);
      const json = await res.json();
      if (json.status === "processing") {
        timers.current.push(window.setTimeout(tick, 4000));
        return;
      }
      const back = json.status === "failed" && (await refund(id, ticket));
      setVersions((all) => all.map((v) => (v.id === id ? { ...v, ...json, ...(back ? { error: `${json.error ?? "it didn't come out"}. Your shoots were given back.` } : {}) } : v)));
    };
    timers.current.push(window.setTimeout(tick, 2000));
  }

  /** The brief with the chosen look's light, so the plan describes the same look the stills use. */
  function lookBrief(): Brief {
    const l = LOOKS.find((x) => x.id === look && x.prompt);
    return l ? { ...brief, lighting: l.prompt, background: l.label } : brief;
  }

  /** Free step: reads the uploaded Reel into a prompt, one line per shot, that the user can edit. */
  async function readReel() {
    if (!reference) return;
    setReading(true);
    setError("");
    try {
      const form = new FormData();
      // The browser measures the cuts and camera itself; if it can't, the AI still reads the video.
      setReadStep("Measuring the cuts and camera…");
      const watched = await watchReel(reference, (p) => setReadStep(`Measuring the cuts and camera… ${Math.round(p * 100)}%`)).catch((e) => {
        console.warn("Couldn't measure the Reel:", e);
        return null;
      });
      setMeasured(watched?.measure ?? null);
      if (watched) {
        const { seconds: long, cuts } = watched.measure;
        form.set("measured", JSON.stringify({ seconds: long, cuts: cuts.map((c) => ({ time: c.time, sway: Math.min(1, Math.max(0, ...c.path.map((q) => Math.hypot(q.x, q.y)))) })) }));
        // The strips help the reading, but never at the cost of an upload that is too big.
        const room = 4_400_000 - reference.size;
        if (watched.strips.reduce((n, b) => n + b.size, 0) < room) watched.strips.forEach((b, i) => form.append("strip", b, `shot-${i + 1}.jpg`));
      }
      if (notes.length) form.set("notes", JSON.stringify(notes));
      setReadStep("Reading every shot of the Reel, then writing your version… (about 2 minutes, keep this page open)");
      form.set("reference", reference);
      form.set("types", JSON.stringify(types));
      form.set("noModel", noModel ? "1" : "");
      if (modelDescription) form.set("modelDescription", modelDescription);
      const res = await fetch("/api/video/read-reel", { method: "POST", body: form });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      const options = (json.options ?? []) as { id: string; label: string; hint: string; prompt: string }[];
      setReelOptions(options);
      setReelChoice(options[0]?.id ?? "");
      setReelPrompt(options[0]?.prompt ?? "");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't read the Reel.");
    } finally {
      setReading(false);
      setReadStep("");
    }
  }

  /** Re-read: start over from the Reel, dropping the edited prompt and anything made from it. */
  function rereadReel() {
    setPlan(null);
    setStills(null);
    setGenerate("");
    void readReel();
  }

  /** A scene whose text asks for a transformation gets enough time to show it; every other scene keeps the Reel's timing. */
  function planned(prompt: string, seconds: number): PlanShot {
    return findChange(prompt) && seconds < CHANGE_SECONDS ? { prompt, seconds: CHANGE_SECONDS, reel: seconds } : { prompt, seconds };
  }

  /** The user confirmed their prompt: make the video from exactly these lines. */
  function generateFromPrompt(film: boolean) {
    const shots = parseReelPrompt(reelPrompt);
    if (!shots.length) {
      setError('Write one line per shot with its timing, like "0–1.5s: a hand holds the earring up to the camera".');
      return;
    }
    setError("");
    setStills(null);
    setStraight(film);
    setPlan({ concept: "Made from your Reel prompt", shots: shots.map(({ prompt, seconds }) => planned(prompt, seconds)), exact: true });
    setGenerate("stills");
  }

  useEffect(() => {
    if (hasReel && !reelPrompt && !reading) void readReel();
    // Read once when the video studio opens with a Reel; "Re-read Reel" reads again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasReel]);

  // Generate video: stills for the new plan first; filming (the costly part) waits for the user's OK on them.
  useEffect(() => {
    if (generate === "stills" && plan?.exact) {
      setGenerate("film");
      void makeStills().then((ok) => {
        if (!ok) setGenerate(""); // e.g. not signed in: free the Generate button again
      });
    } else if (generate === "film" && stills && stills.every((s) => !s.busy)) {
      if (!stills.every((s) => s.image)) {
        setGenerate("");
        setError("Some pictures failed. Press Redo on them before filming.");
      } else if (!straight) setGenerate("");
      else if (!writingMotion) {
        // The movement texts are ready too: film without another stop.
        setGenerate("");
        setStraight(false);
        void filmInOne([]);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [generate, plan, stills, writingMotion]);

  /** Free step: the AI writes the mini movie's idea and shots, which the user can edit before filming. */
  async function makePlan() {
    setPlanning(true);
    setError("");
    try {
      const res = await fetch("/api/video/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ brief: lookBrief(), types, noModel, seconds, storyline: storyline || undefined, image: shot?.url ?? undefined, model: modelDescription || undefined }),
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

  /** Free step: writes how each shot moves, for the user to read and change before filming. Keeps what they already wrote. */
  async function writeMotions(shots: PlanShot[], again = false) {
    setWritingMotion(true);
    let motions: string[] = [];
    try {
      const res = await fetch("/api/video/motion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shots: shots.map((x) => plainText(x.prompt).slice(0, 600)), types, noModel }),
      });
      const json = await res.json();
      if (res.ok && Array.isArray(json.motions)) motions = json.motions;
    } catch {
      // Offline or busy: the shot's own text is used, and the user can still edit it.
    }
    setPlan((p) => p && { ...p, shots: p.shots.map((x, i) => (x.motion && !again ? x : { ...x, motion: motions[i] || plainMotion(plainText(x.prompt)) })) });
    if (again) setStills((all) => all && all.map((s) => ({ ...s, clip: undefined })));
    setWritingMotion(false);
  }

  /** The user changed one shot's picture text or movement. A changed movement means that shot is filmed again. */
  function editShot(i: number, change: Partial<PlanShot>) {
    setPlan((p) => p && { ...p, shots: p.shots.map((x, j) => (j === i ? { ...x, ...change } : x)) });
    if (change.motion !== undefined || change.by || change.move) setStills((all) => all && all.map((s, j) => (j === i ? { ...s, clip: undefined } : s)));
  }

  /** The text of every scene as it will be used: the plan once it exists, otherwise the Reel prompt being written. */
  const sceneTexts = plan ? plan.shots.map((x) => x.prompt) : reelMode ? parseReelPrompt(reelPrompt).map((x) => x.prompt) : [];

  /** Writes @name into the prompt: at the cursor in the Reel prompt, or at the end of the shot typed in last. */
  function mention(name: string) {
    if (reelMode && !stills) {
      const box = promptBox.current;
      const at = box && box.selectionStart > 0 ? box.selectionStart : reelPrompt.split("\n")[0].length;
      const before = reelPrompt.slice(0, at);
      const after = reelPrompt.slice(at);
      changeReelPrompt(`${before}${before && !/\s$/.test(before) ? " " : ""}@${name}${after && !/^[\s.,;:!?]/.test(after) ? " " : ""}${after}`);
    } else if (plan) {
      const i = Math.min(lastShot.current, plan.shots.length - 1);
      editShot(i, { prompt: `${plan.shots[i].prompt.trimEnd()} @${name}` });
    }
  }

  function changeReelPrompt(text: string) {
    setReelPrompt(text);
    setReelOptions((all) => all.map((o) => (o.id === reelChoice ? { ...o, prompt: text } : o)));
  }

  /** A renamed photo keeps its place in every prompt that mentions it. */
  function renameHelp(id: string, name: string) {
    const from = helpPhotos.find((h) => h.id === id)?.name;
    if (!from) return;
    setHelpPhotos((all) => all.map((h) => (h.id === id ? { ...h, name } : h)));
    setReelPrompt((t) => renameMentions(t, from, name));
    setReelOptions((all) => all.map((o) => ({ ...o, prompt: renameMentions(o.prompt, from, name) })));
    setPlan((p) => p && { ...p, shots: p.shots.map((x) => ({ ...x, prompt: renameMentions(x.prompt, from, name) })) });
  }

  const helpBox = (
    <HelpPhotos
      photos={helpPhotos}
      usedIn={(name) => sceneTexts.flatMap((t, i) => (mentions(t, name) ? [i + 1] : []))}
      unknown={unknownMentions(sceneTexts.join("\n"), helpPhotos.map((h) => h.name))}
      disabled={reading || Boolean(cutting) || generate !== "" || Boolean(stills?.some((s) => s.busy))}
      onAdd={(more) => setHelpPhotos((all) => [...all, ...more])}
      onRemove={(id) => setHelpPhotos((all) => all.filter((h) => h.id !== id))}
      onRename={renameHelp}
      onMention={mention}
    />
  );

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
      poll(json.id, json.ticket);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't start the video.");
    } finally {
      setMaking(false);
    }
  }

  const pictureSlots: PictureSlot[] = sceneTexts.flatMap((t, i) => [
    { key: String(i), label: `Scene ${i + 1}`, text: plainText(t) },
    ...(findChange(plainText(t)) ? [{ key: `${i}-middle`, label: `Scene ${i + 1}, halfway`, text: "The change is half done" }, { key: `${i}-after`, label: `Scene ${i + 1}, end`, text: "The change is finished" }] : []),
  ]);
  const ownBox = (
    <OwnPictures slots={pictureSlots} own={own} disabled={reading || Boolean(cutting) || Boolean(changing) || generate !== "" || Boolean(stills?.some((s) => s.busy))} onPick={pickOwn} />
  );
  const colorBox = (
    <ColorVibe vibe={vibe} disabled={Boolean(cutting)} onChange={setVibe} />
  );

  /** The color table that gives these clips the picked vibe; nothing when none is picked. */
  async function vibeCube(clips: Stretch[]): Promise<string | undefined> {
    if (!vibe) return undefined;
    const amount = STRENGTHS.find((s) => s.id === vibe.strength)!.amount;
    return cubeFile(vibeChange(await readColors(clips), vibe.colors, amount));
  }

  /** Cuts the clips into the finished video, in the picked color vibe. */
  async function cutVideo({ files, pieces, moves }: Omit<Cut, "vibe">, says: string): Promise<Blob> {
    const urls = new Map([...files].map(([name, blob]) => [name, URL.createObjectURL(blob)]));
    try {
      const cube = await vibeCube(pieces.map((p) => ({ video: files.get(p.url)!, from: p.from ?? 0, seconds: p.seconds })));
      const blob = await joinShots(
        pieces.map(({ url, from, seconds: s, cube: own, nudge }) => ({ url: urls.get(url)!, from, seconds: s, cube: own, nudge })),
        // Camera moves are made from the full picture; a film from the AI is 720 pixels wide.
        { moves, cube, size: pieces.every((p) => p.url.startsWith(CAMERA)) ? [1080, 1920] : undefined, onProgress: (p) => setCutting(`${says} ${Math.round(p * 100)}%`) },
      );
      return blob;
    } finally {
      urls.forEach((url) => URL.revokeObjectURL(url));
    }
  }

  /** Gives the video on screen the vibe that is picked now, without filming again. */
  async function recolor() {
    if (!cut || !current) return;
    setError("");
    setDownload(null);
    setCutting("Changing the colors…");
    try {
      const blob = await cutVideo(cut, "Changing the colors…");
      setVersions((all) => {
        setView(all.length);
        return [...all, { ...current, cut: { ...cut, vibe }, id: `movie-${Date.now()}`, status: "done" as const, recolored: true, url: URL.createObjectURL(blob), revision: vibe ? `Colors of ${vibe.name}, ${vibe.strength}` : "Original colors" }];
      });
    } catch (e) {
      setError(`Couldn't change the colors: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setCutting("");
    }
  }

  // Image-first mini movie (video mode with a plan): one approved still per shot, then each still is animated and cut together.
  const imageFirst = Boolean(directForm);

  async function requestStill(
    i: number,
    anchor: Blob | null,
    currentPass: string,
    startOf?: Blob,
    same?: Blob,
    more: { stage?: Stage; fix?: string; prompt?: string; /** The picture as it is, to change one thing in it. */ now?: Blob } = {},
  ): Promise<{ still: Still; pass: string }> {
    if (!directForm || !plan) throw new Error("Plan the mini movie first.");
    const text = more.prompt ?? plan.shots[i].prompt;
    const form = directForm();
    form.set("brief", JSON.stringify(brief));
    form.set("shot", text);
    if (more.stage) form.set("stage", more.stage);
    if (more.fix) form.set("fix", more.fix);
    form.set("concept", plan.concept);
    form.set("look", look);
    if (vibe) form.set("vibe", vibeWords(vibe.colors));
    if (currentPass) form.set("pass", currentPass);
    if (anchor) form.append("anchor", new File([anchor], "anchor.jpg", { type: "image/jpeg" }));
    if (startOf) form.append("start", new File([startOf], "start.jpg", { type: "image/jpeg" }));
    if (same) form.append("same", new File([same], "same.jpg", { type: "image/jpeg" }));
    if (more.now) form.append("now", new File([more.now], "now.jpg", { type: "image/jpeg" }));
    // A picture drawn from its partner's already shows what that scene took from a help photo: sent again, it would be redrawn in another spot.
    const texts = plan.shots.map((x) => plainText(x.prompt));
    const partner = same ? plan.shots[framePartner(texts, i)]?.prompt ?? "" : "";
    const helps = more.stage ? [] : helpPhotos.filter((h) => mentions(text, h.name) && !mentions(partner, h.name) && (!more.now || mentions(more.fix ?? "", h.name)));
    helps.forEach((h) => form.append("help", h.file));
    form.set("helpNames", JSON.stringify(helps.map((h) => h.name)));
    const res = await fetch("/api/video/keyframe", { method: "POST", body: form });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error);
    const jpg = await toJpeg(json.image);
    return { still: { image: jpg.url, blob: jpg.blob, warning: json.warning ?? "", busy: false, camera: json.exact ? { front: json.front, at: json.at } : undefined }, pass: json.pass || currentPass };
  }

  /** Saves the Reel and its stills to My shoots (signed-in users; quietly skipped otherwise). */
  async function saveReel(blob: Blob, list: Still[]) {
    try {
      void list; // the stills were already saved as they were made
      const id = await currentShoot();
      if (!id) return;
      await saveShot(id, { blob, slot: 0, version: 2, revision: plan?.concept.slice(0, 200) });
      setSaved("Saved to My shoots.");
    } catch (e) {
      setSaved(`Not saved to My shoots: ${e instanceof Error ? e.message : "unknown error"}`);
    }
  }

  /** The halfway and finished pictures of a scene that asks for a transformation, drawn from its first picture. */
  async function withChange(i: number, start: Still, currentPass: string, prompt?: string, fix?: string): Promise<Still> {
    if (!start.blob) return start;
    try {
      const [mid, end] = await Promise.all(
        (["middle", "after"] as const).map(async (stage) => {
          const mine = own[`${i}-${stage}`];
          if (mine && !fix) return { ...mine, warning: "" };
          const { still } = await requestStill(i, null, currentPass, undefined, start.blob!, { stage, fix, prompt });
          keepPicture(i, still, stage);
          return { image: still.image!, blob: still.blob!, warning: still.warning };
        }),
      );
      return { ...start, mid, end, warning: start.warning || end.warning, busy: false };
    } catch (e) {
      return { ...start, busy: false, mid: null, end: null, error: `The pictures of the change didn't work: ${e instanceof Error ? e.message : "try Redo"}` };
    }
  }

  /** Makes the end frame for shot i from its approved start, then stores both. */
  async function withEnd(i: number, start: Still, currentPass: string, prompt = plan?.shots[i]?.prompt ?? ""): Promise<Still> {
    if (!start.blob) return start;
    if (findChange(prompt)) return withChange(i, start, currentPass, prompt);
    // A Reel is filmed in one go from its start pictures, so no end pictures are needed (or paid for).
    if (plan?.exact) return { ...start, busy: false };
    // A close-up's start is the brand's real photo, edited; a drawn end frame would redraw the earring, so it animates from the start alone.
    if (/close[- ]?up|macro|on her ear|ear fills|fill(s)? the frame/i.test(prompt)) return { ...start, busy: false };
    try {
      const r = await requestStill(i, null, currentPass, start.blob, undefined, { prompt });
      return r.still.image && r.still.blob ? { ...start, end: { image: r.still.image, blob: r.still.blob } } : start;
    } catch {
      return { ...start, end: null }; // the shot still works from its start frame alone
    }
  }

  /** A video that starts from the user's own picture is paid for like any other, before the AI makes the missing ones. */
  async function startVideo(): Promise<string> {
    const form = new FormData();
    form.set("open", "1");
    if (pass) form.set("pass", pass);
    const res = await fetch("/api/video/keyframe", { method: "POST", body: form });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error);
    return json.pass || pass;
  }

  /** The user picked or removed a picture of their own. Before the pictures are made it only waits; after, it goes straight in. */
  function pickOwn(key: string, picture: OwnPicture | null) {
    setOwn((all) => {
      const rest = Object.fromEntries(Object.entries(all).filter(([k]) => k !== key));
      return picture ? { ...rest, [key]: picture } : rest;
    });
    if (!picture || !stills) return;
    const [i, stage] = [Number(key.split("-")[0]), key.split("-")[1]];
    if (!stills[i]) return;
    const put = (s: Still) => setStills((all) => all && all.map((x, j) => (j === i ? s : x)));
    if (stage === "middle") put({ ...stills[i], mid: picture, error: undefined });
    else if (stage === "after") put({ ...stills[i], end: picture, warning: "", error: undefined });
    else {
      const start: Still = { image: picture.image, blob: picture.blob, warning: "", busy: true };
      put(start);
      void withEnd(i, start, pass).then((done) => put({ ...done, busy: false }));
    }
  }

  /** Makes every shot's start and end stills; false if it couldn't start (for example, not signed in). */
  async function makeStills(): Promise<boolean> {
    if (!plan) return false;
    shootRef.current = null; // a fresh set of stills is a new shoot
    savedVersions.current = {};
    setError("");
    const n = plan.shots.length;
    setStills(Array.from({ length: n }, () => ({ image: null, blob: null, warning: "", busy: true })));
    void writeMotions(plan.shots); // ready to read by the time the stills are
    try {
      // The first still sets the model, outfit and light; the others copy it. It must be a shot that shows her:
      // a hand-only opening has no face, hair or outfit for the rest to copy.
      const texts = plan.shots.map((x) => plainText(x.prompt));
      const handOnly = (j: number) => nobodyIn(texts[j]);
      const a = Math.max(0, plan.shots.findIndex((_, j) => !handOnly(j)));
      const mine = (j: number): Still | null => (own[j] ? { image: own[j].image, blob: own[j].blob, warning: "", busy: false } : null);
      const first = own[a] ? { still: mine(a)!, pass: await startVideo() } : await requestStill(a, null, pass);
      setPass(first.pass);
      if (!own[a]) keepPicture(a, first.still);
      window.dispatchEvent(new Event("jcs-credits-changed"));
      setStills((all) => all && all.map((s, j) => (j === a ? { ...first.still, busy: true } : s)));
      // Shots that share a frame are drawn from each other's still, so everything else stays identical across the cut.
      const sameAs = (j: number) => frameFrom(texts, j, a);
      // One promise per shot, created up front so any shot can wait for the one it copies.
      const done: ((b: Blob | null) => void)[] = [];
      const made = plan.shots.map((_, j) => (j === a ? Promise.resolve(first.still.blob) : new Promise<Blob | null>((r) => (done[j] = r))));
      // A scene that copies the frame of an earlier scene with a transformation copies how that scene ENDS.
      const ended: ((b: Blob | null) => void)[] = [];
      const finals = plan.shots.map((x, j) => (findChange(x.prompt) ? new Promise<Blob | null>((r) => (ended[j] = r)) : made[j]));
      await Promise.all([
        withEnd(a, first.still, first.pass).then((done) => {
          ended[a]?.(done.end?.blob ?? done.blob);
          setStills((all) => all && all.map((s, j) => (j === a ? done : s)));
        }),
        ...plan.shots.map(async (_, i) => {
          if (i === a) return;
          const resolve = done[i];
          try {
            const k = sameAs(i);
            // Never wait on a shot that waits on this one.
            const same = k >= 0 && k !== i && k < made.length && sameAs(k) !== i ? ((await (k < i ? finals[k] : made[k])) ?? undefined) : undefined;
            const r = own[i] ? { still: mine(i)! } : await requestStill(i, first.still.blob, first.pass, undefined, same);
            resolve(r.still.blob);
            if (!own[i]) keepPicture(i, r.still);
            setStills((all) => all && all.map((s, j) => (j === i ? { ...r.still, busy: true } : s)));
            const done = await withEnd(i, r.still, first.pass);
            ended[i]?.(done.end?.blob ?? done.blob);
            setStills((all) => all && all.map((s, j) => (j === i ? done : s)));
          } catch (e) {
            resolve(null);
            ended[i]?.(null);
            setStills((all) => all && all.map((s, j) => (j === i ? { ...s, busy: false, error: e instanceof Error ? e.message : "Failed" } : s)));
          }
        }),
      ]);
      return true;
    } catch (e) {
      setStills(null);
      setError(e instanceof Error ? e.message : "Couldn't make the stills.");
      return false;
    }
  }

  async function redoStill(i: number) {
    if (!stills) return;
    // Copy the model from a still that shows her: a hand-only shot has no face, hair or outfit to copy.
    const texts = (plan?.shots ?? []).map((x) => plainText(x.prompt));
    const handOnly = (j: number) => nobodyIn(texts[j] ?? "");
    const anchor = (stills.find((s, j) => j !== i && s.blob && !handOnly(j)) ?? stills.find((s, j) => j !== i && s.blob))?.blob ?? null;
    setStills(stills.map((s, j) => (j === i ? { ...s, busy: true, error: undefined } : s)));
    try {
      // A scene that shares its frame with another one is drawn from that picture again, or the pair would jump at the cut.
      const k = framePartner(texts, i);
      const same = k < 0 ? undefined : ((k < i ? stills[k]?.end?.blob : undefined) ?? stills[k]?.blob ?? undefined);
      const r = await requestStill(i, anchor, pass, undefined, same);
      setPass(r.pass);
      keepPicture(i, r.still);
      setStills((all) => all && all.map((s, j) => (j === i ? { ...r.still, busy: true } : s)));
      const done = await withEnd(i, r.still, r.pass);
      setStills((all) => all && all.map((s, j) => (j === i ? done : s)));
    } catch (e) {
      setStills((all) => all && all.map((s, j) => (j === i ? { ...s, busy: false, error: e instanceof Error ? e.message : "Failed" } : s)));
    }
  }

  /** "Smaller bag, fewer flowers": rewrites every scene the sentence is about and changes only those pictures. Nothing is filmed. */
  async function changePictures() {
    const note = pictureNote.trim();
    if (!note || !plan || !stills || changing || stills.some((s) => s.busy)) return;
    setChanged("");
    setChanging("Finding the scenes this is about…");
    try {
      const res = await fetch("/api/video/change-pictures", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note, shots: plan.shots.map((x) => ({ prompt: x.prompt, seconds: x.seconds })) }),
      });
      const json = (await res.json()) as { changes?: PictureChange[]; error?: string };
      if (!res.ok || !json.changes) throw new Error(json.error ?? "That didn't work. Try again.");
      const changes = json.changes;
      if (!changes.length) {
        setChanged("That is about how a scene moves, not its picture. Change its Movement text below.");
        return;
      }
      const old = stills;
      const names = `scene${changes.length > 1 ? "s" : ""} ${changes.map((c) => c.i + 1).join(", ").replace(/, (\d+)$/, " and $1")}`;
      const from = drawFrom(changes, plan.shots.map((x) => x.prompt));
      setPlan((p) => p && { ...p, shots: p.shots.map((x, j) => ({ ...x, prompt: changes.find((c) => c.i === j)?.prompt ?? x.prompt })) });
      setStills((all) => all && all.map((s, j) => (changes.some((c) => c.i === j) ? { ...s, busy: true, error: undefined, clip: undefined } : s)));
      setChanging(`Changing ${names}… (about a minute)`);
      const texts = plan.shots.map((x) => plainText(x.prompt));
      const anchorFor = (i: number) => old.find((s, j) => j !== i && s.blob && !nobodyIn(texts[j]))?.blob ?? null;
      const fresh: Record<number, Still> = {};
      let failed = 0;
      const change = async (c: PictureChange) => {
        const was = old[c.i];
        try {
          let still = was;
          if (c.start || !was.blob) {
            const k = from.get(c.i) ?? -1;
            if (k >= 0 && !fresh[k]) throw new Error(`it has to match scene ${k + 1}, and that one didn't work`);
            const twin = k < 0 ? undefined : ((k < c.i ? fresh[k]?.end?.blob : undefined) ?? fresh[k]?.blob ?? undefined);
            // Wrong jewelry in a close-up starts again from the brand's own photo, not from the wrong picture.
            const again = !was.blob || (/close[- ]?up|macro|on her ear/i.test(c.prompt) && namesJewelry(note));
            const made = twin
              ? await requestStill(c.i, fresh[k].blob, pass, undefined, twin, { prompt: c.prompt })
              : again
                ? await requestStill(c.i, anchorFor(c.i), pass, undefined, undefined, { prompt: c.prompt, fix: note })
                : await requestStill(c.i, null, pass, undefined, undefined, { prompt: c.prompt, fix: note, now: was.blob! });
            setPass(made.pass);
            keepPicture(c.i, made.still);
            still = { ...made.still, mid: was.mid, end: was.end };
            setStills((all) => all && all.map((s, j) => (j === c.i ? { ...still, busy: true } : s)));
          }
          if (findChange(c.prompt)) {
            // Only the pictures in which the changed thing is seen are made again; the others still match, because nothing else moved.
            const need = ([["middle", c.halfway || !was.mid], ["after", c.end || !was.end]] as const).filter(([, yes]) => yes).map(([stage]) => stage);
            const made = await Promise.all(need.map(async (stage) => (await requestStill(c.i, null, pass, undefined, still.blob!, { stage, fix: c.start ? undefined : note, prompt: c.prompt })).still));
            need.forEach((stage, n) => {
              keepPicture(c.i, made[n], stage);
              const picture = { image: made[n].image!, blob: made[n].blob! };
              still = stage === "middle" ? { ...still, mid: picture } : { ...still, end: picture, warning: still.warning || made[n].warning };
            });
          } else if (c.start) still = await withEnd(c.i, { ...still, mid: null, end: null }, pass, c.prompt);
          fresh[c.i] = { ...still, busy: false };
          setStills((all) => all && all.map((s, j) => (j === c.i ? fresh[c.i] : s)));
        } catch (e) {
          failed++;
          setStills((all) => all && all.map((s, j) => (j === c.i ? { ...was, busy: false, error: `This change didn't work, so the old picture is still here: ${e instanceof Error ? e.message : "try again"}` } : s)));
        }
      };
      // The scenes another one is drawn from come first.
      await Promise.all(changes.filter((c) => (from.get(c.i) ?? -1) < 0).map(change));
      await Promise.all(changes.filter((c) => (from.get(c.i) ?? -1) >= 0).map(change));
      if (!failed) {
        setChanged(`Done: changed ${names}. Everything else stayed the same.`);
        setPictureNote("");
      }
    } catch (e) {
      setChanged(e instanceof Error ? e.message : "That didn't work. Try again.");
    } finally {
      setChanging("");
    }
  }

  /** Small pictures of the real jewelry, for filming and for the check (clean cut-outs when there are any). */
  async function productPictures(): Promise<string[]> {
    if (!directForm) return [];
    const form = directForm();
    const files = types.flatMap((_, i) => {
      const all = form.getAll(`product${i}`).filter((f): f is File => f instanceof File && f.type.startsWith("image/"));
      const clean = all.filter((f) => f.name.includes("-clean"));
      return (clean.length ? clean : all).slice(0, types.length > 1 ? 1 : 2);
    });
    return Promise.all(
      files.slice(0, 4).map(async (f) => {
        const url = URL.createObjectURL(f);
        try {
          return (await toJpeg(url, 640, 0.85)).url;
        } finally {
          URL.revokeObjectURL(url);
        }
      }),
    );
  }

  async function filmed(id: string, ticket?: string): Promise<string> {
    for (;;) {
      await sleep(5000);
      const st = await fetch(`/api/video/${encodeURIComponent(id)}`).then((r) => r.json());
      if (st.status === "done" && st.url) return st.url as string;
      if (st.status !== "processing") throw new Error(`${st.error || "the film failed"}${(await refund(id, ticket)) ? ". Your shoots were given back" : ""}`);
    }
  }

  /**
   * Films scenes in one go, so the light and the woman are the same in every shot: the whole Reel, or only the scenes in
   * `revise.only` when the user revises a part. Everything else keeps its old film, untouched. A second AI checks the new scenes;
   * the ones that are clearly wrong are filmed once more, on the app. Then every shot is trimmed to its exact length, new
   * scenes get the colors and position of the film around them, and the Reel's own camera movement is put back on the cuts.
   */
  async function filmInOne(fixes: string[], revise?: { of: Cut; only: number[]; shots: PlanShot[]; pictures: number[] }): Promise<boolean> {
    const pictured = revise?.of.stills ?? stills;
    if (!plan || !pictured || pictured.some((s) => !s.image)) return false;
    const scenes = revise?.shots ?? plan.shots;
    const everything = scenes.map((_, i) => i);
    const old = revise && revise.only.length < scenes.length ? revise.of : null;
    const wanted = old ? revise!.only : everything;
    setError("");
    setDownload(null);
    const names = wanted.map((i) => i + 1).join(" and ");
    const says = wanted.every((i) => byCamera(i, scenes, pictured)) ? "Moving the camera over your pictures… about a minute, keep this page open" : old ? `Filming only scene ${names} again… a few minutes, keep this page open` : "Filming your whole video in one go… about 4 minutes, keep this page open";
    setCutting(says);
    try {
      let list = pictured;
      if (revise?.pictures.length) {
        setCutting(`Making a new picture for scene ${revise.pictures.map((i) => i + 1).join(" and ")}…`);
        const fresh = await Promise.all(
          revise.pictures.map(async (i): Promise<[number, Still]> => {
            const like = pictured.find((s, j) => j !== i && s.blob)?.blob ?? null;
            const { still } = await requestStill(i, like, pass, undefined, undefined, { fix: fixes.join(" "), prompt: scenes[i].prompt });
            return [i, findChange(scenes[i].prompt) ? await withChange(i, still, pass, scenes[i].prompt) : still];
          }),
        );
        list = pictured.map((s, i) => fresh.find(([k]) => k === i)?.[1] ?? s);
        setCutting(says);
      }
      const shots = scenes.map((x) => ({ prompt: plainText(x.prompt).slice(0, 600), motion: plainText(x.motion?.trim() || plainMotion(x.prompt)).slice(0, 900), seconds: x.seconds }));
      const starts = await Promise.all(
        list.map(async (s, i) => {
          if (findChange(shots[i].prompt) && !(s.mid && s.end)) throw new Error(`Scene ${i + 1} has a transformation, but its pictures aren't ready. Press Redo on it first.`);
          const all = findChange(shots[i].prompt) ? [s.image!, s.mid!.image, s.end!.image] : [s.image!];
          return Promise.all(all.map(async (image) => (await toJpeg(image, all.length > 1 ? 600 : 720, 0.85)).url));
        }),
      );
      const products = await productPictures();
      const moves = movesForPlan(scenes.map((x) => x.reel ?? x.seconds), measured);
      const post = async (path: string, body: object) => {
        const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error);
        return json;
      };
      const files = new Map(old?.files);
      const pieces: CutPiece[] = old ? [...old.pieces] : [];

      /** Films these scenes together, checks them, and finds where each one starts in the new film. */
      const film = async (some: number[], fix: string[], pay: { revise?: boolean; part?: boolean; retry?: { id: string; pass: string } }) => {
        const part = some.map((i) => shots[i]);
        // A moment of a scene that stays, so the new film matches the rest of the video.
        const near = everything.filter((i) => !some.includes(i) && pieces[i]).sort((a, b) => Math.abs(a - some[0]) - Math.abs(b - some[0]))[0];
        const match = near === undefined ? undefined : (await grabMoment(files.get(pieces[near].url)!, (pieces[near].from ?? 0) + pieces[near].seconds / 2)).jpeg;
        const { id, ticket } = await post("/api/video/film", { stills: some.flatMap((i) => starts[i]), products, shots: part, types, noModel, steady: moves.some((m) => m.length > 0), fixes: fix.map((f) => f.slice(0, 300)).slice(0, 8), match, pass, ...pay });
        window.dispatchEvent(new Event("jcs-credits-changed"));
        const url = await filmed(id, ticket);
        const name = `film-${id}`;
        keep(20 + (files.size % 20), { url }, some.length < scenes.length ? `Scene ${some.map((i) => i + 1).join(", ")} again` : "Film");
        setCutting("Checking it against your plan and your jewelry…");
        const { problems = [], retry } = (await post("/api/video/check-film", { id, ticket, products, shots: part, types, noModel }).catch(() => ({}))) as { problems?: Problem[]; retry?: string };
        const blob = await fetch(url).then((r) => r.blob());
        const found = await measureVideo(blob);
        const from = shotStarts(filmTimes(part).starts, found);
        return {
          id,
          name,
          blob,
          retry,
          serious: problems.filter((p) => p.serious && some[p.shot - 1] !== undefined).map((p) => ({ ...p, shot: some[p.shot - 1] + 1 })),
          pieces: part.map((x, k): CutPiece => ({ url: name, from: from[k], seconds: Math.max(0.3, Math.min(x.seconds, (from[k + 1] ?? found.seconds) - from[k] - 0.04)) })),
        };
      };
      /** Puts a new film of a scene in the video. It keeps the colors of the film it replaces, unless the colors were the problem. */
      const aboutColor = /\b(?:colou?rs?|light|lighting|dark(?:er)?|bright(?:er)?|warm(?:er)?|cold(?:er)?|cool(?:er)?|yellow|orange|blue|tone|vibe|filter|contrast)\b/i.test(fixes.join(" "));
      const place = (i: number, piece: CutPiece) => {
        const before = pieces[i];
        const colorOf = before && !aboutColor ? (before.colorOf ?? { url: before.url, from: before.from ?? 0, seconds: before.seconds }) : undefined;
        pieces[i] = { ...piece, colorOf };
      };

      // Scenes in which only the camera moves are made here, from the picture itself: nothing is drawn again, and it costs nothing.
      const still = wanted.filter((i) => byCamera(i, scenes, list)), filming = wanted.filter((i) => !still.includes(i));
      for (const i of still) {
        const seconds = scenes[i].seconds, name = `${CAMERA}${i}-${Date.now()}`;
        const clip = await cameraClip(list[i].image!, list[i].camera ?? {}, { move: moveOf(scenes[i]), seconds, seed: i + 1, onProgress: (p) => setCutting(`Moving the camera over scene ${i + 1}… ${Math.round(p * 100)}%`) });
        files.set(name, clip);
        const piece: CutPiece = { url: name, from: 0, seconds };
        if (!pieces[i] || pieces[i].url.startsWith(CAMERA)) pieces[i] = piece;
        else place(i, piece);
      }
      if (filming.length) setCutting(says);

      const revising = versions.some((v) => v.length && !v.recolored && !v.cut?.pieces.every((p) => p.url.startsWith(CAMERA)));
      const first = filming.length ? await film(filming, fixes, { revise: revising, part: Boolean(old) || still.length > 0 }) : null;
      if (first) files.set(first.name, first.blob);
      filming.forEach((i, k) => place(i, first!.pieces[k]));
      let serious = first?.serious ?? [];
      if (first && serious.length && first.retry) {
        // Only the scenes that are wrong are filmed again; the good ones stay.
        const bad = [...new Set(serious.map((p) => p.shot - 1))].sort((a, b) => a - b);
        setCutting(`The check found a problem in scene ${bad.map((i) => i + 1).join(" and ")} (${serious[0].what.slice(0, 80)}). Filming only that again, on us…`);
        try {
          const second = await film(bad, [...fixes, ...serious.map((p) => `Shot ${bad.indexOf(p.shot - 1) + 1}: ${p.fix}`)], { part: bad.length < scenes.length, retry: { id: first.id, pass: first.retry } });
          files.set(second.name, second.blob);
          for (const [k, i] of bad.entries()) {
            const was = serious.filter((p) => p.shot === i + 1);
            const now = second.serious.filter((p) => p.shot === i + 1);
            if (now.length >= was.length) continue; // not better: keep the first one
            place(i, second.pieces[k]);
            serious = [...serious.filter((p) => p.shot !== i + 1), ...now];
          }
        } catch (e) {
          console.warn("The second try didn't work, keeping the first film:", e);
        }
      }

      if (filming.length) setCutting("Joining it so nobody sees where one film ends and the next begins…");
      for (const [i, p] of pieces.entries()) {
        if (p.colorOf && !p.cube && files.has(p.colorOf.url)) {
          const [mine, theirs] = await Promise.all([readColors([{ video: files.get(p.url)!, from: p.from ?? 0, seconds: p.seconds }]), readColors([{ video: files.get(p.colorOf.url)!, from: p.colorOf.from, seconds: p.colorOf.seconds }])]);
          pieces[i] = { ...p, cube: cubeFile(vibeChange(mine, theirs, 1)) };
        }
        const k = sharedFrame(shots[i].prompt, i);
        if (k >= 0 && k < i) {
          // What stays in the same place across the cut must not jump, not even a little.
          const a = await grabMoment(files.get(pieces[k].url)!, (pieces[k].from ?? 0) + pieces[k].seconds - 0.05, 90);
          const b = await grabMoment(files.get(p.url)!, (p.from ?? 0) + 0.05, 90);
          const move = nudgeToMatch(a.grey, b.grey);
          const base = pieces[k].nudge ?? { x: 0, y: 0 };
          const nudge = { x: (move?.x ?? 0) + base.x, y: (move?.y ?? 0) + base.y };
          pieces[i] = { ...pieces[i], nudge: nudge.x || nudge.y ? nudge : undefined };
        }
      }
      const used = new Map([...files].filter(([name]) => pieces.some((p) => p.url === name || p.colorOf?.url === name)));
      const made = { files: used, pieces, moves, shots: scenes, stills: list };
      const blob = await cutVideo(made, "Cutting it to your Reel's exact timing…");
      // The prompts and pictures on screen follow the revision, unless the user is already working on something new.
      if (revise && plan.shots.length === revise.of.shots.length && plan.shots.every((x, i) => x.prompt === revise.of.shots[i].prompt)) {
        setPlan((p) => p && { ...p, shots: scenes });
        setStills(list);
      }
      void saveReel(blob, list);
      const v: Version = {
        id: `movie-${Date.now()}`,
        status: "done",
        url: URL.createObjectURL(blob),
        demo: false,
        cut: { ...made, vibe },
        concept: plan.concept,
        length: pieces.reduce((n, x) => n + x.seconds, 0),
        revision: fixes.length ? `${old ? `Scene ${names}: ` : ""}${fixes[0]}` : undefined,
        note: serious.length ? serious.map((p) => p.what).join(" ") : undefined,
      };
      setVersions((all) => {
        setView(all.length);
        return [...all, v];
      });
      setRevision("");
      setPicked([]);
      setAskPrice(false);
      return true;
    } catch (e) {
      setError(`Couldn't make the video: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    } finally {
      setCutting("");
    }
  }

  /** The scenes this revision is about, as far as the user said it: tapped, or named in the text. */
  const saidParts = cut ? (picked.length ? picked : namedParts(revision, cut.shots)) : [];

  /** What filming these scenes again costs: 1 shoot a scene, or the price of a new video for all of it. */
  const fixPrice = (parts: number[]) => refilmShoots(parts.length, Boolean(cut) && parts.length >= cut!.shots.length);
  /** A remark about the camera, for scenes in which only the camera moves: nothing is filmed for it. */
  const freeFix = Boolean(cut && revision.trim() && aboutCamera(revision) && (saidParts.length ? saidParts : cut.shots.map((_, i) => i)).every((i) => byCamera(i, cut.shots, cut.stills)));

  /** The user says what to change, and which part if they want: only that part is filmed again. */
  async function revisePart() {
    const note = revision.trim();
    if (!note || !cut) return;
    setError("");
    setCutting("Finding the part to change…");
    let parts = saidParts;
    let pictures: number[] = [];
    try {
      const frames = await Promise.all(cut.pieces.map(async (p) => (await grabMoment(cut.files.get(p.url)!, (p.from ?? 0) + 0.1, 320)).jpeg));
      const told = cut.shots.map((x) => ({ prompt: plainText(x.prompt).slice(0, 600), motion: plainText(x.motion ?? "").slice(0, 900), seconds: x.seconds }));
      const res = await fetch("/api/video/find-part", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ note, shots: told, frames, parts }) });
      const json = await res.json();
      if (res.ok) ({ parts, picture: pictures } = json);
    } catch (e) {
      console.warn("Couldn't look for the part:", e);
    }
    if (!parts.length) parts = cut.shots.map((_, i) => i);
    // The button said 1 shoot. When the app finds that more scenes are needed, the user sees the new price and decides.
    if (!saidParts.length && !owner && !freeFix && fixPrice(parts) > 1) {
      setPicked(parts);
      setAskPrice(true);
      setCutting("");
      return;
    }
    setAskPrice(false);
    // A transformation asked for in the revision becomes part of that scene's own text, with its pictures.
    let shots: PlanShot[] = cut.shots;
    if (findChange(note)) {
      const i = parts.find((k) => !findChange(cut.shots[k].prompt));
      if (i !== undefined && !parts.some((k) => findChange(cut.shots[k].prompt))) {
        shots = cut.shots.map((x, k) => (k === i ? { ...x, ...planned(`${x.prompt.replace(/[.\s]+$/, "")}. ${withoutPart(note)}`.slice(0, 600), x.reel ?? x.seconds), motion: undefined } : x));
        pictures = [...new Set([...pictures, i])];
      }
    }
    // Only the camera moves in some of these scenes. A remark about the camera changes that move, for free; a new picture keeps
    // it; anything else (she should turn her head) can only be filmed.
    shots = shots.map((x, k) => {
      if (!parts.includes(k) || !byCamera(k, cut.shots, cut.stills)) return x;
      if (aboutCamera(note)) return { ...x, by: "camera", move: changeMove(moveOf(x), note) };
      return pictures.includes(k) ? x : { ...x, by: "film", motion: [x.motion, withoutPart(note)].filter(Boolean).join(" ").slice(0, MAX_MOTION) };
    });
    // What is wrong with one scene of this video is not a lesson for the next one; a general remark is.
    if ((!saidParts.length || askPrice) && shots.every((x, k) => x === cut.shots[k])) setNotes(saveNotes(addNote(notes, note)));
    await filmInOne([withoutPart(note)], { of: cut, only: parts, shots, pictures });
  }

  async function animate() {
    if (plan?.exact) return void filmInOne([]);
    if (!plan || !stills || stills.some((s) => !s.image)) return;
    let queue: Promise<unknown> = Promise.resolve();
    /** The browser's video tool makes one clip at a time. */
    const oneByOne = <T,>(make: () => Promise<T>): Promise<T> => {
      const next = queue.then(make);
      queue = next.catch(() => {});
      return next;
    };
    setError("");
    setDownload(null);
    setCutting("Bringing each shot to life… about 2 minutes, keep this page open");
    try {
      // Shots that already have a clip keep it (already paid for); only new or redone stills are animated.
      const urls = await Promise.all(
        stills.map(async (s, i) => {
          if (s.clip) return s.clip;
          if (byCamera(i, plan.shots, stills)) {
            const total = plan.shots.reduce((n, x) => n + x.seconds, 0) || seconds;
            return URL.createObjectURL(await oneByOne(() => cameraClip(s.image!, s.camera ?? {}, { move: moveOf(plan.shots[i]), seconds: Math.min(5, Math.max(0.5, (plan.shots[i].seconds * seconds) / total)), seed: i + 1, size: [720, 1280] })));
          }
          const res = await fetch("/api/video/clip", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ image: s.image, end: s.end?.image, scene: i, change: Boolean(s.end && findChange(plan.shots[i].prompt)), prompt: plainText(plan.shots[i].motion?.trim() || plainMotion(plan.shots[i].prompt)), pass }),
          });
          const json = await res.json();
          if (!res.ok) throw new Error(json.error);
          for (;;) {
            await sleep(5000);
            const st = await fetch(`/api/video/${encodeURIComponent(json.id)}`).then((r) => r.json());
            if (st.status === "done" && st.url) {
              keep(20 + i, { url: st.url }, `Shot ${i + 1} clip`);
              setStills((all) => all && all.map((x, j) => (j === i ? { ...x, clip: st.url } : x)));
              return st.url as string;
            }
            if (st.status !== "processing") throw new Error(`${st.error || "a scene failed"}${(await refund(json.id, json.ticket)) ? ". Your shoots were given back" : ""}`);
          }
        }),
      );
      setCutting("Cutting the shots together…");
      const total = plan.shots.reduce((n, x) => n + x.seconds, 0) || seconds;
      const lens = plan.shots.map((x) => Math.min(5, Math.max(0.5, plan.exact ? x.seconds : (x.seconds * seconds) / total)));
      const clips = new Map(await Promise.all(urls.map(async (url, i): Promise<[string, Blob]> => [`clip${i}`, await fetch(url).then((r) => r.blob())])));
      const made = { files: clips, pieces: lens.map((s, i) => ({ url: `clip${i}`, seconds: s })), moves: [], shots: plan.shots, stills };
      const blob = await cutVideo(made, "Cutting the shots together…");
      const movieUrl = URL.createObjectURL(blob);
      void saveReel(blob, stills);
      const v: Version = { id: `movie-${Date.now()}`, status: "done", url: movieUrl, demo: false, concept: plan.concept, cut: { ...made, vibe } };
      setVersions((all) => {
        setView(all.length);
        return [...all, v];
      });
    } catch (e) {
      setError(`Couldn't make the video: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setCutting("");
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
        seconds: current.length ?? seconds,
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
      {imageFirst && <ChipRow title="Look" items={LOOKS} value={look} onChange={setLook} help={help} setHelp={setHelp} />}
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-xs text-stone-500 underline">Advanced: choose the style and camera yourself</summary>
        <ChipRow title="Motion style" items={MOTIONS} value={motion} onChange={setMotion} help={help} setHelp={setHelp} />
        <ChipRow title="Camera angle" items={ANGLES} value={angle} onChange={setAngle} help={help} setHelp={setHelp} />
        <ChipRow title="Camera move" items={MOVES} value={move} onChange={setMove} help={help} setHelp={setHelp} />
      </details>
      

      {reelMode && (
        <div className="mt-5 rounded-2xl border border-black/10 bg-stone-50 p-4">
          <p className="text-xs uppercase tracking-wide text-stone-500">{hasReel ? "Video prompt from your Reel" : "Video prompt"}</p>
          <p className="mt-1 text-xs text-stone-600">
            One line per shot: timing, then what happens. The app already checked it against your Reel, so you can make the video right away, or change anything first.
          </p>
          {reelOptions.length + formats.length > 1 && (
            <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Prompt plan">
              {[...reelOptions, ...formats.filter((f) => !reelOptions.some((o) => o.id === f.id))].map((o, i) => (
                <button
                  key={o.id}
                  type="button"
                  role="radio"
                  aria-checked={reelChoice === o.id}
                  onClick={() => {
                    setReelChoice(o.id);
                    setReelPrompt(o.prompt);
                    if (!reelOptions.some((x) => x.id === o.id)) setReelOptions((all) => [...all, o]);
                  }}
                  disabled={reading || Boolean(cutting) || generate !== ""}
                  className={`rounded-xl border px-3 py-2 text-left text-xs disabled:opacity-50 ${reelChoice === o.id ? "border-black bg-black text-white" : "border-stone-300 bg-white"}`}
                >
                  <span className="block font-medium">
                    {i + 1}. {o.label}
                  </span>
                  <span className={reelChoice === o.id ? "text-white/70" : "text-stone-500"}>{o.hint}</span>
                  {(o as Format).own === true && (
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(e) => {
                        e.stopPropagation();
                        setOwnFormats(deleteOwnFormat(o.id));
                      }}
                      className="ml-2 underline"
                    >
                      remove
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
          <textarea
            ref={promptBox}
            aria-label="Video prompt"
            value={reading && !reelPrompt ? readStep || "Watching your Reel…" : reelPrompt}
            onChange={(e) => changeReelPrompt(e.target.value)}
            disabled={reading || Boolean(cutting) || generate !== ""}
            rows={Math.max(4, reelPrompt.split("\n").length + 1)}
            spellCheck={false}
            className="mt-2 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 font-mono text-sm leading-relaxed outline-none focus:border-black disabled:text-stone-500"
          />
          {measured && !reading && (
            <p className="mt-1 text-xs text-stone-500">
              Measured in your Reel: {measured.cuts.length} {measured.cuts.length === 1 ? "cut" : "cuts"}
              {measured.cuts.some((c) => c.path.length) ? ", and the camera shake around them. Both are copied exactly." : ". The timing is copied exactly."}
            </p>
          )}
          {parseReelPrompt(reelPrompt).map((x, i) => {
            const c = findChange(plainText(x.prompt));
            return c ? (
              <p key={i} className="mt-1 text-xs text-stone-600">
                ✨ Transformation in scene {i + 1}: {c.from} → {c.to}. The app makes a halfway and a finished picture for it{x.seconds < CHANGE_SECONDS ? `, and gives this scene ${CHANGE_SECONDS} seconds so people can see it` : ""}.
              </p>
            ) : null;
          })}
          {helpBox}
          {ownBox}
          {!versions.some((v) => v.cut) && colorBox}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => generateFromPrompt(true)}
              disabled={reading || !reelPrompt.trim() || Boolean(cutting) || generate !== "" || Boolean(stills?.some((s) => s.busy))}
              className="rounded-full bg-black px-6 py-3 text-sm font-medium text-white disabled:opacity-50"
            >
              {generate !== "" || stills?.some((s) => s.busy) ? "Making the pictures…" : cutting ? cutting : `🎬 Make my video (${shoots(VIDEO_SHOOTS)})`}
            </button>
            <button
              type="button"
              onClick={() => generateFromPrompt(false)}
              disabled={reading || !reelPrompt.trim() || Boolean(cutting) || generate !== "" || Boolean(stills?.some((s) => s.busy))}
              className="rounded-full border border-stone-300 px-4 py-2 text-xs disabled:opacity-50"
            >
              Show me the pictures before filming
            </button>
            {hasReel && (
              <button type="button" onClick={rereadReel} disabled={reading || Boolean(cutting) || generate !== ""} className="rounded-full border border-stone-300 px-4 py-2 text-xs disabled:opacity-50">
                {reading ? "Reading…" : "Re-read Reel"}
              </button>
            )}
            {formatName === null ? (
              <button type="button" onClick={() => setFormatName("")} disabled={!reelPrompt.trim()} className="rounded-full border border-stone-300 px-4 py-2 text-xs disabled:opacity-50">
                ⭐ Save as a format
              </button>
            ) : (
              <span className="flex items-center gap-1">
                <input
                  value={formatName}
                  onChange={(e) => setFormatName(e.target.value)}
                  placeholder="Name, e.g. Hand reveal"
                  maxLength={40}
                  className="rounded-full border border-stone-300 px-3 py-1.5 text-xs outline-none focus:border-black"
                />
                <button
                  type="button"
                  disabled={!formatName.trim()}
                  onClick={() => {
                    setOwnFormats(saveOwnFormat(formatName.trim(), reelPrompt, types.length === 1 ? types[0] : ""));
                    setFormatName(null);
                  }}
                  className="rounded-full bg-black px-3 py-1.5 text-xs text-white disabled:opacity-50"
                >
                  Save
                </button>
              </span>
            )}
          </div>
          {!versions.length && !owner && (
            <p className="mt-2 text-xs text-stone-600">Both ways cost the same: {shoots(VIDEO_SHOOTS)} for the whole video, with its pictures.</p>
          )}
        </div>
      )}

      {!reelMode && directForm && formats.length > 0 && (
        <div className="mt-5 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-stone-500">Or use a saved format:</span>
          {formats.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                setFormatOpen(true);
                setReelOptions([f]);
                setReelChoice(f.id);
                setReelPrompt(f.prompt);
              }}
              className="rounded-full border border-stone-300 bg-white px-3 py-1.5"
            >
              ⭐ {f.label}
            </button>
          ))}
        </div>
      )}

      {usesPlan && (!reelMode || plan) && (
        <div className="mt-5 rounded-2xl border border-black/10 bg-stone-50 p-4">
          {!plan ? (
            <>
              {(trendName || storyline || hasVideoReference(brief)) && (
                <p className="mb-2 rounded-lg bg-nwb-lilac/40 px-3 py-2 text-xs">
                  {trendName
                    ? `🔥 Following your trend: ${trendName}. The plan copies its hook, shots and pacing.`
                    : storyline
                      ? "📝 Following your storyline."
                      : "🎞️ Following your reference video's moves and pacing."}
                </p>
              )}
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
              {!reelMode && (<>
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
                      onFocus={() => (lastShot.current = i)}
                      onChange={(e) => editShot(i, { prompt: e.target.value })}
                      rows={3}
                      className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-black"
                    />
                  </li>
                ))}
              </ol>
              {imageFirst && helpBox}
              {imageFirst && ownBox}
              {imageFirst && !versions.some((v) => v.cut) && colorBox}
              </>)}
              {imageFirst ? (
                <div className="mt-4">
                  {stills && (
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      {stills.map((s, i) => (
                        <div key={i} className="space-y-1">
                          <div className="flex aspect-[9/16] items-center justify-center overflow-hidden rounded-xl bg-stone-200 text-center text-xs text-stone-500">
                            {s.image ? (
                              <div className="relative h-full w-full">
                                <img src={s.image} alt={`Shot ${i + 1} still`} className="h-full w-full object-cover" />
                                {s.mid && (
                                  <span className="absolute bottom-1.5 left-1.5 w-1/3 overflow-hidden rounded-md border-2 border-white shadow">
                                    <img src={s.mid.image} alt={`Scene ${i + 1} halfway through the change`} className="aspect-[9/16] w-full object-cover" />
                                    <span className="absolute inset-x-0 bottom-0 bg-black/60 text-[9px] text-white">halfway</span>
                                  </span>
                                )}
                                {s.end ? (
                                  <span className="absolute bottom-1.5 right-1.5 w-1/3 overflow-hidden rounded-md border-2 border-white shadow">
                                    <img src={s.end.image} alt={`Shot ${i + 1} end frame`} className="aspect-[9/16] w-full object-cover" />
                                    <span className="absolute inset-x-0 bottom-0 bg-black/60 text-[9px] text-white">end</span>
                                  </span>
                                ) : s.busy ? (
                                  <span className="absolute bottom-1.5 right-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white">making end…</span>
                                ) : null}
                              </div>
                            ) : s.busy ? (
                              "Making still…"
                            ) : (
                              s.error ?? ""
                            )}
                          </div>
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-stone-500">Scene {i + 1}</span>
                            <button type="button" onClick={() => redoStill(i)} disabled={s.busy || Boolean(cutting)} className="underline disabled:opacity-40">
                              Redo
                            </button>
                          </div>
                          {s.image && s.error && <p className="text-xs text-amber-700">{s.error}</p>}
                          {s.warning && <p className="text-xs text-amber-700">⚠️ Your jewelry may differ: {s.warning}</p>}
                        </div>
                      ))}
                    </div>
                  )}
                  {stills && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void changePictures();
                      }}
                      className="mt-4 rounded-xl border border-stone-200 bg-white p-3 sm:p-4"
                    >
                      <label htmlFor="picture-note" className="text-sm font-medium">
                        What should change?
                      </label>
                      <div className="mt-2 flex gap-2">
                        <input
                          id="picture-note"
                          value={pictureNote}
                          onChange={(e) => setPictureNote(e.target.value)}
                          disabled={Boolean(changing) || Boolean(cutting)}
                          maxLength={MAX_NOTE}
                          placeholder="A smaller bag, and longer hair"
                          className="w-0 min-w-0 flex-1 rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-black disabled:text-stone-500"
                        />
                        <button
                          type="submit"
                          disabled={!pictureNote.trim() || Boolean(changing) || Boolean(cutting) || stills.some((s) => s.busy)}
                          className="shrink-0 rounded-full bg-black px-4 py-2 text-xs font-medium text-white disabled:opacity-40"
                        >
                          {changing ? "Working…" : "Change it (free)"}
                        </button>
                      </div>
                      <p className="mt-2 text-xs text-stone-600" aria-live="polite">
                        {changing || changed || "Say it in your own words. The app changes every scene it is about and leaves the rest alone."}
                      </p>
                    </form>
                  )}
                  <p className="mt-3 text-xs text-stone-600">
                    {!stills && reelMode
                      ? "Making a picture for each line of your prompt."
                      : !stills
                      ? "Step 1: the AI makes a start and an end picture for each shot with your real jewelry. Check them, redo any you don't like (free), then bring them to life: each shot moves from its start to its end, so faces stay the same."
                      : reelMode
                        ? "Check the pictures against your jewelry, and read how each scene moves below. Change anything you like: nothing is filmed until you say so."
                        : "Edit a shot's text above and press Redo to change that still. Then read how each scene moves below, change anything you like, and bring them to life."}
                  </p>
                  {stills && (
                    <div className="mt-4 rounded-xl border border-stone-200 bg-white p-3 sm:p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-medium">How each scene moves</p>
                        <button
                          type="button"
                          onClick={() => void writeMotions(plan.shots, true)}
                          disabled={writingMotion || Boolean(cutting)}
                          className="text-xs underline disabled:opacity-40"
                        >
                          {writingMotion ? "Writing…" : "Suggest again (free)"}
                        </button>
                      </div>
                      <p className="mt-1 text-xs text-stone-600">Pictures with your real piece aren’t filmed by AI, because filming draws everything again: only the camera moves. Want her to move too? Choose “Film it with AI” and write how.</p>
                      <ol className="mt-3 space-y-4">
                        {plan.shots.map((x, i) => (
                          <li key={i} className="text-sm">
                            <p className="text-xs font-medium text-stone-500">
                              Scene {i + 1} · {x.seconds}s
                            </p>
                            {reelMode && (
                              <div className="mt-1">
                                <label htmlFor={`picture-${i}`} className="text-xs text-stone-600">
                                  Picture
                                </label>
                                <textarea
                                  id={`picture-${i}`}
                                  value={x.prompt}
                                  onFocus={() => (lastShot.current = i)}
                                  onChange={(e) => editShot(i, { prompt: e.target.value })}
                                  disabled={Boolean(cutting) || stills[i]?.busy}
                                  maxLength={600}
                                  rows={2}
                                  className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-black disabled:text-stone-500"
                                />
                                <button
                                  type="button"
                                  onClick={() => redoStill(i)}
                                  disabled={!x.prompt.trim() || stills[i]?.busy || Boolean(cutting)}
                                  className="text-xs underline disabled:opacity-40"
                                >
                                  {stills[i]?.busy ? "Making the picture…" : "Remake this picture"}
                                </button>
                              </div>
                            )}
                            {!findChange(x.prompt) && (
                              <div className="mt-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label={`What moves in scene ${i + 1}`}>
                                {(
                                  [
                                    ["camera", "Only the camera moves (free)"],
                                    ["film", "Film it with AI"],
                                  ] as const
                                ).map(([by, label]) => {
                                  const on = byCamera(i, plan.shots, stills) === (by === "camera");
                                  return (
                                    <button
                                      key={by}
                                      type="button"
                                      role="radio"
                                      aria-checked={on}
                                      onClick={() => editShot(i, { by })}
                                      disabled={Boolean(cutting)}
                                      className={`rounded-full border px-3 py-1 text-xs disabled:opacity-50 ${on ? "border-black bg-black text-white" : "border-stone-300 bg-white"}`}
                                    >
                                      {label}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                            {byCamera(i, plan.shots, stills) ? (
                              <div className="mt-2">
                                <p className="text-xs text-stone-600">Your jewelry stays exactly as in the picture: nothing is drawn again, so nobody in the picture moves.</p>
                                <div className="mt-1.5 flex flex-wrap gap-1.5" role="radiogroup" aria-label={`How the camera moves in scene ${i + 1}`}>
                                  {CAMERA_MOVES.map(({ kind, label }) => {
                                    const on = moveOf(x).kind === kind;
                                    return (
                                      <button
                                        key={kind}
                                        type="button"
                                        role="radio"
                                        aria-checked={on}
                                        onClick={() => editShot(i, { move: { kind, speed: 1 } })}
                                        disabled={Boolean(cutting)}
                                        className={`rounded-full border px-3 py-1 text-xs disabled:opacity-50 ${on ? "border-black bg-stone-100 font-medium" : "border-stone-300 bg-white"}`}
                                      >
                                        {label}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            ) : (
                              <div className="mt-2">
                                {stills[i]?.camera && <p className="mb-1 text-xs text-amber-700">Filming draws the scene again, so small details of your jewelry can change. Compare them before you post.</p>}
                                <label htmlFor={`motion-${i}`} className="text-xs text-stone-600">
                                  Movement
                                </label>
                                <textarea
                                  id={`motion-${i}`}
                                  value={x.motion ?? ""}
                                  onChange={(e) => editShot(i, { motion: e.target.value })}
                                  disabled={Boolean(cutting)}
                                  placeholder={writingMotion ? "Writing how this scene moves…" : "What moves, from start to end"}
                                  maxLength={MAX_MOTION}
                                  rows={3}
                                  className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-black disabled:text-stone-500"
                                />
                              </div>
                            )}
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {!stills ? (
                      reelMode ? null : <button type="button" onClick={makeStills} className="rounded-full bg-black px-6 py-3 text-sm font-medium text-white">
                        🖼️ Make the video&apos;s stills ({shoots(VIDEO_SHOOTS)}, filming included)
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={animate}
                          disabled={Boolean(cutting) || writingMotion || stills.some((s) => s.busy || !s.image)}
                          className="rounded-full bg-black px-6 py-3 text-sm font-medium text-white disabled:opacity-50"
                        >
                          {cutting ||
                            (reelMode && versions.some((v) => v.length)
                              ? `🎬 Film it all again (${shoots(VIDEO_SHOOTS)})`
                              : stills.some((s) => s.clip)
                              ? "🎬 Film the scenes you changed (1 shoot each)"
                              : reelMode
                                ? "✅ Looks right, film it"
                                : "🎬 Bring it to life (included)")}
                        </button>
                        <button type="button" onClick={makeStills} disabled={Boolean(cutting) || stills.some((s) => s.busy)} className="rounded-full border border-stone-300 px-4 py-2 text-xs disabled:opacity-50">
                          Redo all stills
                        </button>
                      </>
                    )}
                    {!reelMode && (
                      <button type="button" onClick={() => { setStills(null); makePlan(); }} disabled={planning || Boolean(cutting)} className="rounded-full border border-stone-300 px-4 py-2 text-xs disabled:opacity-50">
                        {planning ? "Thinking…" : "New idea"}
                      </button>
                    )}
                  </div>
                </div>
              ) : (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => make("")}
                  disabled={making || busy}
                  className="rounded-full bg-black px-6 py-3 text-sm font-medium text-white disabled:opacity-60"
                >
                  {making ? "Filming… about 2 minutes, keep this page open" : `🎬 ${versions.length ? "Film this plan" : "Film it"} (${shoots(VIDEO_SHOOTS)})`}
                </button>
                <button type="button" onClick={makePlan} disabled={planning} className="rounded-full border border-stone-300 px-4 py-2 text-xs disabled:opacity-50">
                  {planning ? "Thinking…" : "New idea"}
                </button>
              </div>
              )}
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
            {making ? "Filming… about 2 minutes, keep this page open" : `Make the video (${shoots(VIDEO_SHOOTS)})`}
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
            {saved && current?.id.startsWith("movie-") && (
              <p className="text-center text-xs text-stone-500">
                {saved.startsWith("Saved") ? <a href="/library" className="underline">{saved}</a> : saved}
              </p>
            )}
            {current?.revision && <p className="text-center text-xs text-stone-500">“{current.revision}”</p>}
          </div>

          <div className="space-y-5 text-sm">
            {current?.note && (
              <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs">The check still sees something: {current.note}</p>
            )}
            {current?.id.startsWith("movie-") && current.length ? (
              <div className="space-y-2">
                <p className="font-medium">Want to change something?</p>
                <div className="flex gap-2">
                  <input
                    aria-label="What to change in the video"
                    value={revision}
                    onChange={(e) => {
                      setRevision(e.target.value);
                      if (askPrice) {
                        setAskPrice(false);
                        setPicked([]);
                      }
                    }}
                    maxLength={200}
                    placeholder="Scene 2: the hand is too small"
                    className="min-w-0 flex-1 rounded-lg border border-stone-300 px-3 py-1.5 text-xs outline-none focus:border-black"
                  />
                  <button
                    type="button"
                    onClick={() => void revisePart()}
                    disabled={!revision.trim() || Boolean(cutting) || !cut}
                    className="shrink-0 rounded-full bg-black px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40"
                  >
                    {cutting ? "Working…" : freeFix ? "Fix it (free)" : `Fix it (${shoots(fixPrice(saidParts))})`}
                  </button>
                </div>
                {cut && cut.shots.length > 1 && (
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Which part to change">
                    {cut.shots.map((_, i) => (
                      <button
                        key={i}
                        type="button"
                        aria-pressed={saidParts.includes(i)}
                        onClick={() => setPicked(saidParts.includes(i) ? saidParts.filter((k) => k !== i) : [...saidParts, i].sort((a, b) => a - b))}
                        disabled={Boolean(cutting)}
                        className={`rounded-full border px-3 py-1 text-xs disabled:opacity-50 ${saidParts.includes(i) ? "border-black bg-black text-white" : "border-stone-300 bg-white"}`}
                      >
                        {partLabel(i, cut.shots)}
                      </button>
                    ))}
                  </div>
                )}
                <p className="text-xs text-stone-600" aria-live="polite">
                  {cutting ||
                    (saidParts.length && cut && saidParts.length < cut.shots.length
                      ? `${askPrice ? "This change needs more than one scene. Tap a scene to leave it out, or press Fix it. " : ""}Only scene${saidParts.length > 1 ? "s" : ""} ${saidParts.map((i) => i + 1).join(" and ")} ${saidParts.length > 1 ? "are" : "is"} filmed again. Everything else stays exactly the same.`
                      : saidParts.length
                        ? `${askPrice ? "This change needs the whole video. Tap a scene to leave it out, or press Fix it. " : ""}The whole video is filmed again.`
                        : "Say which part, like “scene 2” or “at 3 seconds”, or tap it. If you don't, the app finds it. Everything else stays exactly the same.")}
                  {!cutting && (owner ? " You're the owner, so nothing is charged." : ` It costs 1 shoot a scene, or ${VIDEO_SHOOTS} for the whole video.`)}
                </p>
                {notes.length > 0 && (
                  <details className="text-xs text-stone-600">
                    <summary className="cursor-pointer underline">What the app remembers ({notes.length})</summary>
                    <ul className="mt-1 space-y-1">
                      {notes.map((n) => (
                        <li key={n} className="flex justify-between gap-2">
                          <span>{n}</span>
                          <button type="button" onClick={() => setNotes(saveNotes(notes.filter((x) => x !== n)))} className="underline">
                            Forget
                          </button>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            ) : current?.id.startsWith("movie-") ? (
              <p className="text-xs text-stone-500">To change it, edit a scene&apos;s movement or redo its picture above, then film again.</p>
            ) : null}
            {cut && current?.id.startsWith("movie-") && (
              <div>
                {colorBox}
                {(vibe?.name !== cut.vibe?.name || vibe?.strength !== cut.vibe?.strength || vibe?.colors !== cut.vibe?.colors) && (
                  <button type="button" onClick={() => void recolor()} disabled={Boolean(cutting)} className="mt-2 rounded-full bg-black px-4 py-2 text-xs font-medium text-white disabled:opacity-40">
                    {cutting ? cutting : vibe ? "Give my video these colors (free)" : "Go back to the original colors (free)"}
                  </button>
                )}
              </div>
            )}
            {!current?.id.startsWith("movie-") && (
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
                  disabled={busy || making}
                  className="rounded-full bg-black px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40"
                >
                  {making ? "Filming…" : `Make a new version (${shoots(VIDEO_SHOOTS)})`}
                </button>
              </div>
              <p className="text-xs text-stone-500">
                {owner ? "You're the owner, so nothing is charged." : `Each new version is a whole new video, so it is ${shoots(VIDEO_SHOOTS)} from your account.`}
              </p>
            </div>
            )}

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
      {error && (
        <p className="mt-4 rounded-lg border border-stone-300 bg-stone-100 px-4 py-3 text-sm">
          {error}
          {/(?:out of|enough) shoots/i.test(error) && (
            <>
              {" "}
              <a href="/account#buy" className="underline">
                Buy shoots
              </a>
            </>
          )}
        </p>
      )}
    </section>
  );
}
