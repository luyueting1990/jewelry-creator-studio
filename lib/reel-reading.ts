import { z } from "zod";
import { nobodyIn } from "./who";

/** Turns the AI's reading of a Reel into the editable prompt, and builds the questions it is asked. */

export const Line = z.object({ start: z.coerce.number().min(0), end: z.coerce.number().positive(), action: z.string().min(2) });
export const Plans = z.object({ shotForShot: z.array(Line).min(1), hook: z.array(Line).min(1) });
export type Plans = z.infer<typeof Plans>;

/** What the browser measured in the uploaded Reel. */
export const Measured = z.object({
  seconds: z.number().positive().max(120),
  cuts: z.array(z.object({ time: z.number().min(0), sway: z.number().min(0).max(1) })).max(40),
});
export type Measured = z.infer<typeof Measured>;

/** Long enough to say who, where and how; the picture step takes up to 600. */
const MAX_LINE = 480;

/** "1.5" stays "1.5", "3.0" becomes "3". */
const t = (n: number) => String(Math.round(n * 100) / 100);

/** One "0–1.5s: action" line per shot. */
export function toPrompt(lines: Plans["shotForShot"]): string {
  return lines
    .slice(0, 6)
    .filter((l) => l.end > l.start && l.start < 10)
    .map((l) => `${t(l.start)}–${t(Math.min(l.end, 10))}s: ${l.action.replace(/\s+/g, " ").trim().slice(0, MAX_LINE)}`)
    .join("\n");
}

/** Puts a line's start and end on the measured cuts when they are almost there already. */
export function snap<T extends { start: number; end: number }>(lines: T[], measured: Measured | null): T[] {
  const marks = measured ? [0, ...measured.cuts.map((c) => c.time), measured.seconds] : [];
  const near = (n: number) => marks.find((m) => Math.abs(m - n) <= 0.2) ?? n;
  return lines.map((l) => ({ ...l, start: near(l.start), end: near(l.end) }));
}

/** The facts the AI must not guess: when the cuts land and when the camera moves. */
export function measuredFacts(m: Measured | null): string {
  if (!m) return "";
  const shots = [0, ...m.cuts.map((c) => c.time)].map((s, i) => `Shot ${i + 1}: ${t(s)}–${t(m.cuts[i]?.time ?? m.seconds)}s`);
  const moving = m.cuts.filter((c) => c.sway > 0).map((c) => `${t(c.time)}s`);
  return `These were MEASURED in the video, so use them exactly and do not add or drop cuts:
${shots.join("\n")}
${moving.length ? `The whole picture shakes or swings around these cuts (someone moves the camera): ${moving.join(", ")}. Nobody jumps, falls or walks in because of it.` : "The camera is steady around the cuts."}
One strip of pictures per shot is attached in order: its first, middle and last moment. Trust the strips over your impression of the video.`;
}

type Ask = { one: string; pieces: string; noModel: boolean; model: string; measured: Measured | null; notes: string[] };

const words = z.string().catch("");
/** One shot of the Reel, as plain facts. Nothing about the brand yet. */
export const Fact = z.object({
  start: z.coerce.number().min(0),
  end: z.coerce.number().positive(),
  /** Nobody stands in the picture; the arm of whoever films may still reach in. */
  nobody: z.boolean().catch(false),
  /** The number of an earlier shot with the same place and camera position, or 0. */
  sameAs: z.coerce.number().int().catch(0),
  camera: words,
  place: words,
  hand: words,
  item: words,
  person: words,
  touch: words,
  moves: words,
});
export type Fact = z.infer<typeof Fact>;
export const Facts = z.object({ idea: words, shots: z.array(Fact).min(1).max(40) });
export type Facts = z.infer<typeof Facts>;

/** First look: only what is really in the Reel, shot by shot. */
export function factsQuestion({ measured }: Ask): string {
  return `Watch this whole Reel carefully, with its real timestamps. ${measuredFacts(measured)}
Write down the plain facts of every shot, like a film editor's log. Describe only what you see; never guess, and never add an arrival, a walk-in, a jump, a reaction or a transformation that is not there. For every shot:
- "start", "end": seconds.
- "nobody": true when nobody stands in the front of the picture at its first moment (an arm that reaches in from the edge is not somebody; far-away passers-by don't count).
- "sameAs": the number of the earlier shot with the same place and the same camera position, or 0.
- "camera": how far (macro, close, head to waist, whole body), from where (eye level, from above, from below), and the lens feel (wide-angle, selfie, long lens).
- "place": where it is, in a few words.
- "hand": every hand or arm that reaches in from the edge of the frame: whose it is (the person who films, the woman herself), from which edge, and what it does. "" if there is none.
- "item": the one thing the shot is about, in two to four words ("black sunglasses").
- "person": who is there at the first moment, how much of them is seen, where in the frame, the pose and the expression. Say "already there" when they are. "" if nobody.
- "touch": where exactly the item is in the frame, and what touches it. When a shot follows one with sameAs, say what became of the item: is it now WORN, where on the body, and does the same hand still hold or touch it in the same spot of the frame?
- "moves": what really moves, and what the camera does ("dips down and swings back up at the end"). A held pose is a held pose.
Then "idea": in one or two sentences, the trick that makes this Reel work: what connects one shot to the next, and what the viewer understands.
Return JSON {"idea": "...", "shots": [{"start": 0, "end": 1.5, "nobody": true, "sameAs": 0, "camera": "", "place": "", "hand": "", "item": "", "person": "", "touch": "", "moves": ""}]}.`;
}

/** Second look: the brand's version, written from the facts and checked against the Reel at the same time. */
export function plansQuestion(facts: Facts, { one, pieces, noModel, model, measured, notes }: Ask, worn: string): string {
  return `This Reel was logged shot by shot. The log:
${JSON.stringify(facts)}
${measuredFacts(measured)}
Watch the Reel again. Where the log is wrong, trust the Reel. Then write the brand's version: the same idea ("${facts.idea}"), the same shots, order, timing, cuts, camera and hands, so that someone who knows the Reel recognizes it at once.
What changes:
- EVERY item the Reel is about, in every shot, becomes the brand's ${pieces}. Call it "the ${one}" and never describe how it looks. The Reel's own items never appear.
- ${noModel ? "Nobody is shown. Keep hands only if the Reel has them." : `The person becomes the brand's model${model ? ` (${model})` : ""}. The Reel's own person and clothes never appear.`}
- The ${one} is worn like this: ${worn}. When a hand holds the item in an empty place and the next shot shows the person with it, the hand holds the ${one} in the exact spot of the frame where it is worn after the cut, and after the cut the SAME hand is still there, touching the ${one} she now wears.
- Jewelry is small: keep the Reel's angle and lens feel, but where the Reel shows a whole body, come closer (head to waist), so the ${one} is clearly seen.
Write TWO plans, one line per shot, 10 seconds at most:
- "shotForShot": the Reel's shots in order, at most 6 lines. If the Reel repeats one trick in many places, keep its first rounds.
- "hook": 3 or 4 lines for selling the ${one}: the Reel's opening trick and its first reveal with their exact timing, then one moment where she moves so the ${one} swings or catches the light, and end on a close-up of the ${one}${noModel ? "" : " on her"}.
Each line is two to four plain sentences, under 420 characters, complete enough that a stranger who never saw the Reel would film the same picture. In this order: "Hard cut:" when it starts with one, and "same frame as shot N" when the place and the camera stay; how close and from where the camera looks; the place; "Nobody is there." when the picture is empty, or that the model is ALREADY there, with her pose; whose hand comes in from which edge, and exactly what it holds or touches; what the camera or she does.
${notes.length ? `This user corrected earlier videos like this. Follow the ones that apply here:\n${notes.map((n) => `- ${n}`).join("\n")}\n` : ""}Return JSON {"shotForShot": [{"start": 0, "end": 1.5, "action": "..."}], "hook": [ ...same shape ]}.`;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const end = (s: string) => s.trim().replace(/[.\s]+$/, "") + ".";

/** Words that can't belong to the item's own description: "the hand puts sunglasses" is about sunglasses, not "hand puts sunglasses". */
const NOT_ITS = "(?:hands?|arms?|fingers?|model|person|wom[ae]n|m[ae]n|she|he|and|with|on|in|of|to|\\w+ing|\\w+[^s\\W]s)\\b";

/** Any item of the Reel that is still named becomes the brand's piece. */
function swapItem(text: string, item: string, one: string): string {
  const head = item.toLowerCase().replace(/[^\p{L}\p{N}\s'-]/gu, " ").trim().split(/\s+/).pop() ?? "";
  if (head.length < 3 || new RegExp(`^${escape(one)}s?$`, "i").test(head)) return text;
  return text.replace(new RegExp(`\\b(?:(?:a|an|the|her|his|this|that|some)\\s+(?:pair\\s+of\\s+)?(?:(?!${NOT_ITS})[\\w-]+\\s+){0,3}?)?${escape(head)}\\b`, "gi"), `the ${one}`).replace(/((?:^|[.!?]\s+))the /g, "$1The ");
}

/**
 * Makes sure every line says what the log saw: an empty picture stays empty, a person is already there, a pair shares its
 * frame, and the Reel's own item is gone. The AI writes well but forgets; this doesn't.
 */
export function complete(lines: Plans["hook"], facts: Facts | null, one: string): Plans["hook"] {
  if (!facts) return lines;
  const factOf = (l: { start: number }) => facts.shots.findIndex((f) => Math.abs(f.start - l.start) <= 0.25);
  const at = lines.map(factOf);
  return lines.map((l, i) => {
    const f = facts.shots[at[i]];
    if (!f) return l;
    let action = swapItem(l.action, f.item, one);
    /** Puts a fact in front, after the "Hard cut:" the line may start with. */
    const lead = (fact: string) => {
      const cut = /^hard cut\b(?:\s*[:,.]|\s+to\b)?\s*/i.exec(action);
      const rest = action.slice(cut?.[0].length ?? 0).replace(/^\p{L}/u, (c) => c.toUpperCase());
      action = cut ? `Hard cut: ${fact}. ${rest}` : `${fact[0].toUpperCase()}${fact.slice(1)}. ${rest}`;
    };
    const pair = f.sameAs ? at.indexOf(f.sameAs - 1) : -1;
    if (pair >= 0 && pair < i && !/same (?:frame|framing|picture|view)/i.test(action)) lead(`same frame as shot ${pair + 1}`);
    if (f.nobody && !nobodyIn(action)) lead("nobody is there");
    return { ...l, action };
  });
}

/** The Reel's log as a plan, for when the second look fails: plain, but true to the Reel. */
export function planFromFacts(facts: Facts, one: string): Plans {
  const line = (f: Fact, i: number): z.infer<typeof Line> => {
    const said = [
      f.sameAs ? `same frame as shot ${f.sameAs}` : "",
      f.camera,
      f.place,
      f.nobody ? "Nobody is there" : f.person ? "The model is already there" : "",
      f.hand,
      f.touch,
      f.moves,
    ].map((x) => x.trim()).filter(Boolean).map((x) => end(x[0].toUpperCase() + x.slice(1)));
    return { start: f.start, end: f.end, action: swapItem(i ? `Hard cut: ${said.join(" ").replace(/^\w/, (c) => c.toLowerCase())}` : said.join(" "), f.item, one) };
  };
  const shots = facts.shots.slice(0, 6).map(line);
  return { shotForShot: shots, hook: shots.slice(0, 4) };
}
