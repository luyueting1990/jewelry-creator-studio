import { z } from "zod";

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

/** "1.5" stays "1.5", "3.0" becomes "3". */
const t = (n: number) => String(Math.round(n * 100) / 100);

/** One "0–1.5s: action" line per shot. */
export function toPrompt(lines: Plans["shotForShot"]): string {
  return lines
    .slice(0, 6)
    .filter((l) => l.end > l.start && l.start < 10)
    .map((l) => `${t(l.start)}–${t(Math.min(l.end, 10))}s: ${l.action.replace(/\s+/g, " ").trim().slice(0, 300)}`)
    .join("\n");
}

/** The checked plan, unless checking it lost the brand's piece: then the first one was the better plan. */
export function keepPiece(draft: Plans, checked: Plans, one: string): Plans {
  const shown = (lines: Plans["hook"]) => lines.filter((l) => new RegExp(`\\b${one}s?\\b`, "i").test(l.action)).length;
  const better = (a: Plans["hook"], b: Plans["hook"]) => (shown(b) < shown(a) ? a : b);
  return { shotForShot: better(draft.shotForShot, checked.shotForShot), hook: better(draft.hook, checked.hook) };
}

/** Puts a line's start and end on the measured cuts when they are almost there already. */
export function snap(lines: Plans["shotForShot"], measured: Measured | null): Plans["shotForShot"] {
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

export function readQuestion({ one, pieces, noModel, model, measured, notes }: Ask): string {
  return `Watch this whole Reel carefully, with its real timestamps. ${measuredFacts(measured)}
Step 1 (for yourself), for every shot note:
- The FIRST moment: framing (how close, from where), what is already in the picture, exactly where the hand or item sits in the frame, whose hand it is, who is already there and in what pose, and what touches what.
- What really moves after that, and what stays still. A held pose is a held pose.
- At each cut: what stays in exactly the same place, and what is suddenly different.
Describe only what you see. Never add an arrival, a walk-in, a jump, a reaction, a transformation (one thing turning into another) or an extra beat that is not there, and never merge beats. Something that is swapped at a cut is a cut, not a transformation.
Step 2: rewrite those shots for a jewelry brand, keeping the timing, order, cuts, framing and camera exactly. The item the Reel features becomes the brand's ${pieces}; call it "the ${one}" and never describe how it looks. When the Reel features a different item in each place, every one of them becomes the ${one}: the Reel's own items, people and clothes never appear in a plan. ${noModel ? "There is no person: keep hands only if the Reel has them." : `The person in the Reel becomes the brand's model${model ? ` (${model})` : ""}; she wears the ${one} whenever the person in the Reel wears or uses the item.`}
Write TWO plans, each one line per shot with real start and end seconds (10 seconds at most):
- "shotForShot": the Reel's shots as they are, at most 6 lines. If the Reel repeats one trick in many places, keep its first rounds.
- "hook": a short version for selling the ${one}, 3 or 4 lines: the Reel's opening trick and its first reveal with their exact timing, then one moment where she moves so the ${one} swings or catches the light, and end on a close-up of the ${one}${noModel ? "" : " on her"}.
Each action is one or two plain sentences under 260 characters that a stranger could film from. Say what is in the picture at the first moment ("she is already there, ..." when she is), where things sit in the frame, and what stays exactly the same from the shot before. When the place, the camera and a held item stay the same across a cut, write "same frame as shot 1" (with that shot's number). Say whose hand it is whenever a hand appears. Start with "Hard cut:" when the shot begins with a hard cut.
${notes.length ? `This user corrected earlier videos like this. Follow the ones that apply here:\n${notes.map((n) => `- ${n}`).join("\n")}\n` : ""}Return JSON {"shotForShot": [{"start": 0, "end": 1.5, "action": "..."}], "hook": [ ...same shape ]}.`;
}

/** Second look: the AI compares its own plans with the Reel and corrects them before the user sees anything. */
export function checkQuestion(plans: Plans, ask: Ask): string {
  return `Here are two plans someone wrote after watching this Reel, to remake it with a brand's ${ask.pieces}:
${JSON.stringify(plans)}
${measuredFacts(ask.measured)}
Watch the Reel again and check every line against it, as a strict film editor. Look for: wrong start or end times; something said to happen that does not happen in the Reel (walking in, falling, turning, reacting); a person described as arriving when they are already in place at the first moment; the wrong framing or distance; a hand or item that moves in the plan but keeps its place in the Reel, or the other way round; a change at a cut that is missing or invented; one thing "turning into" another when the Reel only cuts. The brand's ${ask.one} instead of the Reel's item is on purpose, and "hook" may end with its own swing and close-up of the ${ask.one}.
The plans are for the brand, so they are right to differ from the Reel in what is shown: every item that is held up, given or put on is the ${ask.one}${ask.noModel ? "" : ", and the person is the brand's model"}. Never put the Reel's own item, person or clothes back in, and replace any that are still there. "hook" stays 3 or 4 lines.
Correct every mistake and keep what is right, in the same style and shape. Never describe how the ${ask.one} looks.
Return JSON {"shotForShot": [...], "hook": [...]} with the corrected plans.`;
}
