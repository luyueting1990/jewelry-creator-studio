/** Creative motion styles for the 5-second video, written for jewelry. */
export const MOTIONS = [
  { id: "push", label: "Slow push-in", prompt: "Slow, smooth cinematic push-in toward the jewelry until it fills much of the frame." },
  { id: "orbit", label: "Orbit", prompt: "The camera glides in a smooth half-circle orbit around the jewelry, light sliding across its surface." },
  { id: "turn", label: "Turn to camera", prompt: "The model slowly turns her head toward the camera, revealing the jewelry, then holds a confident look." },
  { id: "hair", label: "Hair flip reveal", prompt: "The model flips or sweeps her hair back in slow motion, revealing the jewelry as it swings and catches the light." },
  { id: "sway", label: "Swing & sway", prompt: "Gentle head movement makes the jewelry swing and sway naturally, with playful, rhythmic motion." },
  { id: "sparkle", label: "Light sweep sparkle", prompt: "A bright light sweep travels across the jewelry, producing crisp glints and sparkles, camera nearly still." },
  { id: "look", label: "Look up", prompt: "The model starts looking down, then lifts her eyes and chin to the camera, the jewelry framed in focus." },
  { id: "hand", label: "Hand reveal", prompt: "A hand enters the frame and touches or presents the jewelry, then pulls away for a clean hero hold." },
  { id: "spin", label: "Spin on display", prompt: "The jewelry rotates slowly on a display or pedestal, showing it from every side, studio light glinting." },
  { id: "silk", label: "Silk unveil", prompt: "A piece of silky fabric slides away across the frame, unveiling the jewelry in a single elegant reveal." },
  { id: "petals", label: "Falling petals", prompt: "Soft flower petals or confetti drift down through the frame around the jewelry, dreamy and playful." },
  { id: "snap", label: "Snap zoom", prompt: "A fast, energetic snap zoom onto the jewelry, then a slow drift, like a fashion reel." },
] as const;

export type MotionId = (typeof MOTIONS)[number]["id"];
