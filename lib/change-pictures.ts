import { z } from "zod";
import { findChange } from "./change";
import { framePartner, nobodyIn } from "./who";
import { plainText, unknownMentions } from "./help-photos";
import { namedParts, withoutPart } from "./which-part";

/** "Smaller rose, fewer leaves": what one sentence changes in the pictures, before anything is filmed. */
export type PictureChange = {
  /** The scene, from 0. */
  i: number;
  /** Its text with the change written in. */
  prompt: string;
  /** Which of its pictures show the thing that changes. "halfway" and "end" only exist in scenes with a transformation. */
  start: boolean;
  halfway: boolean;
  end: boolean;
};

export const MAX_NOTE = 200;
const MAX_PROMPT = 600;

const flag = z.coerce.boolean().catch(false);
const Answer = z.object({
  scenes: z.array(z.object({ scene: z.coerce.number().int(), text: z.string().catch(""), start: flag, halfway: flag, end: flag })).catch([]),
});

export function changeQuestion(note: string, prompts: string[]): string {
  return `A shop owner is making a short video. The AI draws one picture for the start of each scene from the scene's text. A scene in which one thing turns into another also has a "halfway" and an "end" picture. The scenes:
${prompts.map((p, i) => `Scene ${i + 1}${findChange(plainText(p)) ? " (start, halfway and end picture)" : " (start picture)"}: ${p}`).join("\n")}

They looked at the pictures and want this changed: "${note}"

Rewrite the text of every scene whose pictures must change.
- Change only what they ask. Keep every other sentence word for word, with every name that starts with @, "Hard cut", "same frame as shot ...", "Nobody is there", the camera and the actions.
- The same thing (an object, clothes, the place, the person) must look the same in every scene where it is seen. Change all of those scenes and use the same words for it, even when they name only one.
- "Too big", "smaller", "more" or "less" becomes something the AI can draw: a size next to something else in the same picture, or a number of things.
- When the old text says the opposite of what they want, rewrite those words. Never leave both.
- At most ${MAX_PROMPT - 60} characters for a scene.
For each of those scenes say in which of its pictures the changed thing is seen: "start", "halfway", "end". When a thing turns into another one, the first thing is seen at the start and halfway, the new thing halfway and at the end.
If they only talk about how something moves, the sound or the length, no picture changes: return an empty list.
Return JSON {"scenes": [{"scene": 1, "text": "the whole new text of the scene", "start": true, "halfway": false, "end": false}]}`;
}

const kept = (before: string, after: string, words: RegExp) => !words.test(before) || words.test(after);

/** The new text, or the old one with the user's words behind it when the AI lost something the pictures need. */
function safeText(before: string, after: string, note: string): string {
  const text = after.replace(/\s+/g, " ").trim();
  const names = [...before.matchAll(/@([\p{L}\p{N}_-]+)/gu)].map((m) => m[1].toLowerCase());
  const a = plainText(before);
  const b = plainText(text);
  const good =
    text.length > 1 &&
    text.length <= MAX_PROMPT &&
    names.every((n) => text.toLowerCase().includes(`@${n}`)) &&
    unknownMentions(text, names).length === 0 &&
    kept(before, text, /\bsame (?:frame|framing|picture|view)\b/i) &&
    // Nobody comes in or goes away unless the user talks about a person.
    (nobodyIn(a) === nobodyIn(b) || /\b(?:model|she|her|he|him|wom[ae]n|m[ae]n|girl|boy|person|people|nobody|no one|empty|alone)\b/i.test(note)) &&
    (Boolean(findChange(a)) === Boolean(findChange(b)) || /\b(?:turn|change|transform|become|morph)/i.test(note));
  if (good) return text;
  const said = withoutPart(note).replace(/[.\s]+$/, "");
  return `${before.trim()} ${said[0]?.toUpperCase() ?? ""}${said.slice(1)}.`.slice(0, MAX_PROMPT);
}

/** Checks the AI's answer against the scenes. Empty when no picture changes. */
export function readChanges(json: unknown, note: string, prompts: string[]): PictureChange[] {
  const seen = new Set<number>();
  return Answer.parse(json)
    .scenes.map((s) => ({ ...s, i: s.scene - 1 }))
    .filter((s) => s.i >= 0 && s.i < prompts.length && !seen.has(s.i) && Boolean(seen.add(s.i)))
    .map((s) => {
      const prompt = safeText(prompts[s.i], s.text, note);
      const turns = Boolean(findChange(plainText(prompt)));
      const start = s.start || !turns || (!s.halfway && !s.end);
      return { i: s.i, prompt, start, halfway: turns && (s.halfway || start), end: turns && s.end };
    })
    .sort((a, b) => a.i - b.i);
}

/** Without the AI: the scenes the user names, with their words added. Empty when they name none. */
export function plainChanges(note: string, shots: { prompt: string; seconds: number }[]): PictureChange[] {
  return namedParts(note, shots).map((i) => {
    const prompt = safeText(shots[i].prompt, "", note);
    const turns = Boolean(findChange(plainText(prompt)));
    return { i, prompt, start: true, halfway: turns, end: turns };
  });
}

/**
 * The order to draw in. Two scenes that share a frame must match, so only one of them is changed and the other is
 * drawn from it: the one with the person leads, otherwise the earlier one. Gives the scene to draw from, or -1.
 */
export function drawFrom(changes: PictureChange[], prompts: string[]): Map<number, number> {
  const texts = prompts.map((p, i) => plainText(changes.find((c) => c.i === i)?.prompt ?? p));
  const again = new Set(changes.filter((c) => c.start).map((c) => c.i));
  return new Map(
    changes.map(({ i }) => {
      const k = framePartner(texts, i);
      if (k < 0 || !again.has(k) || !again.has(i)) return [i, -1];
      const leads = nobodyIn(texts[i]) !== nobodyIn(texts[k]) ? nobodyIn(texts[i]) : k < i;
      return [i, leads ? k : -1];
    }),
  );
}
