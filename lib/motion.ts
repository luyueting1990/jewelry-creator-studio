/** Creative motion styles for the 5-second video, written for jewelry. */
export const MOTIONS = [
  { id: "director", label: "✨ Creative director", help: "The AI invents a new campaign idea every time, based on what is trending on Reels this week: 3 or 4 creative shots with quick cuts and surprising moves. You don't have to choose anything.", prompt: "" },
  { id: "ref", label: "Match my reference", help: "Copies the camera moves, pacing and action from the reference post or video (or storyline) you added in step 3.", prompt: "" },
  { id: "push", label: "Slow push-in", help: "The camera slowly moves closer until the jewelry fills the frame. Calm and elegant, works for anything.", prompt: "Slow, smooth cinematic push-in toward the jewelry until it fills much of the frame." },
  { id: "orbit", label: "Orbit", help: "The camera circles around the jewelry so light slides across it. Shows the piece from several angles.", prompt: "The camera glides in a smooth half-circle orbit around the jewelry, light sliding across its surface." },
  { id: "turn", label: "Turn to camera", help: "The model slowly turns her head to the camera, revealing the jewelry. Best for earrings and necklaces.", prompt: "The model slowly turns her head toward the camera, revealing the jewelry, then holds a confident look." },
  { id: "hair", label: "Hair flip reveal", help: "The model sweeps her hair back in slow motion and the jewelry swings into view. A strong Reels hook.", prompt: "The model flips or sweeps her hair back in slow motion, revealing the jewelry as it swings and catches the light." },
  { id: "sway", label: "Swing & sway", help: "Gentle head movement makes the jewelry swing naturally. Best for dangly statement earrings.", prompt: "Gentle head movement makes the jewelry swing and sway naturally, with playful, rhythmic motion." },
  { id: "sparkle", label: "Light sweep sparkle", help: "A bright light sweeps across the jewelry and makes it glint. Best for metal, crystals and shine.", prompt: "A bright light sweep travels across the jewelry, producing crisp glints and sparkles, camera nearly still." },
  { id: "look", label: "Look up", help: "The model looks down, then lifts her eyes to the camera with the jewelry in focus.", prompt: "The model starts looking down, then lifts her eyes and chin to the camera, the jewelry framed in focus." },
  { id: "hand", label: "Hand reveal", help: "A hand comes in, touches or presents the jewelry, then moves away. Best for rings and bracelets.", prompt: "A hand enters the frame and touches or presents the jewelry, then pulls away for a clean hero hold." },
  { id: "reach", label: "Hand to lens", help: "The model slowly reaches her hand toward the camera, so rings and bracelets fill the frame. Pairs well with Wide-angle close.", prompt: "The model slowly reaches her hand toward the camera lens, fingers relaxed, so the rings and bracelets grow large in frame, then she pulls back slightly." },
  { id: "pose", label: "Sculptural poses", help: "The model moves slowly between two or three sculptural poses (hand to face, hand to neck), like a campaign shoot.", prompt: "The model moves slowly through two or three sculptural editorial poses, such as hand to cheek, then hand to neck, each held briefly, like a fashion campaign." },
  { id: "cursor", label: "Cursor click zoom", help: "A retro pixel computer cursor glides in, clicks on the jewelry, and the camera zooms in close on it. The playful 'shop this' moment from Kive's ad.", prompt: "A large retro black-and-white pixel computer mouse cursor (classic arrow pointer) glides into the frame as a flat graphic overlay, moves to the jewelry and clicks on it with a small click pulse; right after the click the camera quickly zooms in to an extreme close-up of that jewelry, which stays sharp and exact. The cursor is the only graphic; no other text or UI." },
  { id: "spin", label: "Spin on display", help: "The jewelry turns on a stand or pedestal, showing every side. Best with no model.", prompt: "The jewelry rotates slowly on a display or pedestal, showing it from every side, studio light glinting." },
  { id: "silk", label: "Silk unveil", help: "Silky fabric slides away and unveils the jewelry. Great for launches and new drops.", prompt: "A piece of silky fabric slides away across the frame, unveiling the jewelry in a single elegant reveal." },
  { id: "petals", label: "Falling petals", help: "Petals or confetti drift down around the jewelry. Playful and dreamy, good for gifting posts.", prompt: "Soft flower petals or confetti drift down through the frame around the jewelry, dreamy and playful." },
  { id: "snap", label: "Snap zoom", help: "A fast zoom onto the jewelry, then a slow drift. Energetic, like a fashion reel.", prompt: "A fast, energetic snap zoom onto the jewelry, then a slow drift, like a fashion reel." },
] as const;

export type MotionId = (typeof MOTIONS)[number]["id"];

/** Camera angle, combined with the motion style. "auto" lets the style decide. */
export const ANGLES = [
  { id: "auto", label: "Auto", help: "Let the motion style choose the angle.", prompt: "" },
  { id: "wide", label: "Wide-angle close", help: "A wide lens very close to the model, so hands and jewelry near the camera look big and dramatic. The campaign look in Kive's ads.", prompt: "Camera angle: ultra wide-angle lens very close to the subject, strong perspective so hands and jewelry nearest the lens look large and dramatic, editorial campaign look." },
  { id: "under", label: "Under the chin", help: "Very low, close and looking up past the chin and neck. Bold and sculptural, great for necklaces and earrings.", prompt: "Camera angle: very low and close, looking up past the chin and neck, wide-angle, sculptural editorial look." },
  { id: "macro", label: "Macro close-up", help: "Very close on the jewelry so every detail and texture shows.", prompt: "Camera angle: extreme macro close-up on the jewelry, shallow depth of field." },
  { id: "eye", label: "Eye level", help: "Straight on at the model's eye level. Natural and direct.", prompt: "Camera angle: eye level, straight on." },
  { id: "low", label: "Low angle", help: "Looking up from below. Makes the shot feel bold and powerful.", prompt: "Camera angle: low angle looking up, bold and confident." },
  { id: "high", label: "Top-down", help: "Looking straight down from above, like a flat lay.", prompt: "Camera angle: high, top-down view." },
  { id: "profile", label: "Side profile", help: "From the side, so earrings and the jawline stand out.", prompt: "Camera angle: side profile." },
  { id: "shoulder", label: "Over the shoulder", help: "From behind the model's shoulder, catching the jewelry as she turns.", prompt: "Camera angle: over the shoulder from behind the model." },
  { id: "dutch", label: "Tilted (Dutch)", help: "The camera is tilted sideways for an edgy, fashion-editorial feel.", prompt: "Camera angle: Dutch tilt, the frame tilted about 15 degrees, editorial." },
] as const;

/** Camera movement, combined with the motion style. "auto" lets the style decide. */
export const MOVES = [
  { id: "auto", label: "Auto", help: "Let the motion style choose how the camera moves.", prompt: "" },
  { id: "static", label: "Locked off", help: "The camera stays still; only the model or the light moves.", prompt: "Camera movement: locked off, the camera does not move." },
  { id: "dolly-in", label: "Dolly in", help: "The camera glides smoothly toward the jewelry.", prompt: "Camera movement: smooth dolly in toward the jewelry." },
  { id: "pull-back", label: "Pull back", help: "Starts close on the jewelry and glides back to show the whole look.", prompt: "Camera movement: starts tight on the jewelry and pulls back to reveal the full look." },
  { id: "pan", label: "Pan", help: "The camera turns sideways across the scene.", prompt: "Camera movement: slow horizontal pan." },
  { id: "tilt", label: "Tilt up", help: "The camera tilts from the outfit up to the jewelry and face.", prompt: "Camera movement: tilt up from the outfit to the jewelry." },
  { id: "handheld", label: "Handheld", help: "A slight natural shake, like a phone video. Feels real and casual.", prompt: "Camera movement: handheld, slight natural shake, casual phone-video feel." },
  { id: "crane", label: "Crane down", help: "The camera floats down from above to the jewelry. Cinematic.", prompt: "Camera movement: crane down from above to the jewelry." },
] as const;

export function cameraLine(angle?: string | null, move?: string | null): string {
  const a = ANGLES.find((x) => x.id === angle)?.prompt ?? "";
  const m = MOVES.find((x) => x.id === move)?.prompt ?? "";
  return [a, m].filter(Boolean).join(" ");
}
