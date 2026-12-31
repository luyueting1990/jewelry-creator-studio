import { hasVideoReference, type Brief } from "./brief";
import { generateJson, type Part } from "./gemini";
import { MOTIONS } from "./motion";
import { weeklyTrends } from "./weekly-trends";

/**
 * The AI creative director: invents a bold, specific, multi-shot concept for the video,
 * different every time, so the user doesn't have to direct it. Returns a timed script
 * the video model renders as one clip with cuts (like a campaign reel).
 */
export async function directVideo(opts: {
  brief: Brief;
  wearing: string;
  noModel: boolean;
  seconds: number;
  storyline?: string;
  revision?: string;
  photos?: Part[];
  model?: string;
}): Promise<{ concept: string; script: string; shots: { prompt: string; seconds: number }[] }> {
  // With no storyline from the user, ride one of this week's trends so the video feels current.
  let trendLine = "";
  const hasReference = hasVideoReference(opts.brief);
  if (!opts.storyline && !hasReference) {
    const weekly = await weeklyTrends().catch(() => null);
    const pick = weekly?.trends[Math.floor(Math.random() * weekly.trends.length)];
    if (pick) trendLine = ` Base it on this format trending on Reels right now, "${pick.name}": hook ${pick.hook}; moves ${pick.moves}.`;
  }
  const ideas = MOTIONS.filter((m) => m.prompt && !["cursor", "petals"].includes(m.id))
    .map((m) => `${m.label}: ${m.prompt}`)
    .join("\n");
  // With a trend, storyline or reference, copy it shot for shot; the energetic defaults would override its feel.
  const follow = Boolean(opts.storyline) || hasReference;
  const FOLLOW_RULES = `Rules: recreate the trend/reference SHOT FOR SHOT: the same number of shots (3 to 6), in the same order, with the same framing, camera move, action, light and mood as its shot plan. Keep its feel exactly (if it is moody and minimal, stay moody and minimal: no laughing, walking or hair tossing unless it says so). Only swap in this jewelry and this model, and make every movement fluid and natural, never frozen. ONE consistent look for the whole film. No graphics, cursors, text, overlays, particles or visual effects: only real camera work and real light (real shadows are fine). Shot seconds add up to exactly ${opts.seconds}.`;
  const DEFAULT_RULES = `Rules: it must feel alive, energetic and scroll-stopping, never stiff or calm-and-boring. Use DIFFERENT shot sizes: at least one wide or full-body shot where she really moves (walks toward camera, spins, dances, flips her hair), one medium shot, and one close-up where the jewelry swings and catches light; at most one macro shot. Make the camera move with intent (handheld follow, whip pan, tracking, low-angle dolly), not slow push-ins every time. Hook in the first second. ONE consistent look for the whole film: the same location, the same light and color grade (${opts.brief.lighting}; palette ${opts.brief.palette.join(", ")}), the same outfit and hair in every shot, and the concept sentence must describe exactly that look. No graphics, cursors, text, overlays, particles or visual effects of any kind: only real camera work on a real scene. The model is alive and fluid like a real fashion film: in every shot she moves continuously through more than one natural action (turns, walks, touches her hair, looks to camera, laughs, spins), never just one stiff movement, and the camera moves with her. 3 or 4 shots with hard cuts, timed to fill exactly ${opts.seconds} seconds. Every shot has a different camera angle and a different, specific action, and at least one shot is surprising.`;
  const json = (await generateJson([
    ...(opts.photos ?? []),
    {
      text: `You are the creative director of a bold, award-winning jewelry brand campaign for Instagram Reels (think Kive, Jacquemus, Bottega ads: wide-angle lenses close to the model, sculptural poses, hands reaching toward the lens, macro details, fast confident cuts).
Write an original ${opts.seconds}-second vertical video concept for ${opts.noModel ? `${opts.wearing}, with no person` : `a model wearing ${opts.wearing}`}.${opts.model ? ` The model must be exactly this person in every shot: ${opts.model}.` : ""}
Look and feel to keep: lighting ${opts.brief.lighting}; background ${opts.brief.background}; palette ${opts.brief.palette.join(", ")}; mood ${opts.brief.mood}.${hasReference ? ` MOST IMPORTANT: the user gave a reference video. Recreate its camera moves, action, pacing and cuts as closely as possible, only swapping in this jewelry: ${opts.brief.camera}. Framing like the reference: ${opts.brief.framing}. Pose: ${opts.brief.pose}.` : ""}${opts.storyline ? ` MOST IMPORTANT: the user chose this storyline or trend. Keep its hook, its shots in the same order, its camera moves and its pacing; only make it work with this jewelry and model: ${opts.storyline}.` : ""}${opts.revision ? ` The user asked to change: ${opts.revision}.` : ""}${trendLine}
${follow ? FOLLOW_RULES : DEFAULT_RULES} The jewelry is the hero in every shot and must stay exactly as in the photos; never add other jewelry. If the model's face appears in a shot, it is visible from the first moment of that shot (at least in profile): never open on the back of her head and reveal her face later, because the video model would have to invent her face. Every shot shows each piece where it is worn (earrings on the ears, rings on fingers, bracelets on wrists, necklaces on the neck): never a shot of a bare hand or body part that neither wears nor holds the pieces; if the reference shows a hand, the hand frames the face or ear near the jewelry. No text on screen.
Ideas you may use, remix or ignore:
${ideas}
${opts.storyline || opts.revision ? "Only if the user's own storyline or change says that one thing turns into another may a shot do that; otherwise nothing ever transforms." : "Nothing ever transforms into something else."}
Return JSON {"concept": "one short catchy sentence naming the idea", "script": "Shot 1 (0-2s): ... Cut to Shot 2 (2-4s): ... (each shot: camera angle and lens, camera move, exact action, light)", "look": "one sentence fixing the location, light, color grade, outfit and hair shared by every shot", "shots": [{"prompt": "the same shot as a short standalone cinematographer brief, at most 200 characters: angle and lens, camera move, the model's continuous actions; call the jewelry 'the jewelry'", "seconds": 2}]} where the shots' seconds add up to exactly ${opts.seconds}.`,
    },
  ])) as { concept?: string; script?: string; look?: string; shots?: { prompt?: string; seconds?: number }[] };
  void json.look; // the shared look is carried by the brief's lighting in every shot
  const shots = (json.shots ?? [])
    // Every shot carries the shared look, so the cuts feel like one film.
    .map((x) => ({ prompt: String(x.prompt ?? "").slice(0, 300), seconds: Math.max(1, Math.round(Number(x.seconds) || 2)) }))
    .filter((x) => x.prompt)
    .slice(0, follow ? 6 : 4);
  return { concept: String(json.concept ?? "").slice(0, 200), script: String(json.script ?? "").slice(0, 1500), shots };
}
