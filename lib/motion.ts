/** Creative motion styles for the 5-second video, written for jewelry. */
export const MOTIONS = [
  { id: "push", label: "Slow push-in", help: "The camera slowly moves closer until the jewelry fills the frame. Calm and elegant, works for anything.", prompt: "Slow, smooth cinematic push-in toward the jewelry until it fills much of the frame." },
  { id: "orbit", label: "Orbit", help: "The camera circles around the jewelry so light slides across it. Shows the piece from several angles.", prompt: "The camera glides in a smooth half-circle orbit around the jewelry, light sliding across its surface." },
  { id: "turn", label: "Turn to camera", help: "The model slowly turns her head to the camera, revealing the jewelry. Best for earrings and necklaces.", prompt: "The model slowly turns her head toward the camera, revealing the jewelry, then holds a confident look." },
  { id: "hair", label: "Hair flip reveal", help: "The model sweeps her hair back in slow motion and the jewelry swings into view. A strong Reels hook.", prompt: "The model flips or sweeps her hair back in slow motion, revealing the jewelry as it swings and catches the light." },
  { id: "sway", label: "Swing & sway", help: "Gentle head movement makes the jewelry swing naturally. Best for dangly statement earrings.", prompt: "Gentle head movement makes the jewelry swing and sway naturally, with playful, rhythmic motion." },
  { id: "sparkle", label: "Light sweep sparkle", help: "A bright light sweeps across the jewelry and makes it glint. Best for metal, crystals and shine.", prompt: "A bright light sweep travels across the jewelry, producing crisp glints and sparkles, camera nearly still." },
  { id: "look", label: "Look up", help: "The model looks down, then lifts her eyes to the camera with the jewelry in focus.", prompt: "The model starts looking down, then lifts her eyes and chin to the camera, the jewelry framed in focus." },
  { id: "hand", label: "Hand reveal", help: "A hand comes in, touches or presents the jewelry, then moves away. Best for rings and bracelets.", prompt: "A hand enters the frame and touches or presents the jewelry, then pulls away for a clean hero hold." },
  { id: "spin", label: "Spin on display", help: "The jewelry turns on a stand or pedestal, showing every side. Best with no model.", prompt: "The jewelry rotates slowly on a display or pedestal, showing it from every side, studio light glinting." },
  { id: "silk", label: "Silk unveil", help: "Silky fabric slides away and unveils the jewelry. Great for launches and new drops.", prompt: "A piece of silky fabric slides away across the frame, unveiling the jewelry in a single elegant reveal." },
  { id: "petals", label: "Falling petals", help: "Petals or confetti drift down around the jewelry. Playful and dreamy, good for gifting posts.", prompt: "Soft flower petals or confetti drift down through the frame around the jewelry, dreamy and playful." },
  { id: "snap", label: "Snap zoom", help: "A fast zoom onto the jewelry, then a slow drift. Energetic, like a fashion reel.", prompt: "A fast, energetic snap zoom onto the jewelry, then a slow drift, like a fashion reel." },
] as const;

export type MotionId = (typeof MOTIONS)[number]["id"];
