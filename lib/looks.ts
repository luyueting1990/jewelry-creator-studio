/** Art-directed looks the user picks, so the AI doesn't guess the colors and light. "brief" keeps the shot brief's look. */
export const LOOKS = [
  { id: "brief", label: "From my brief", help: "Uses the light, colors and background from your shot brief.", prompt: "" },
  {
    id: "cobalt",
    label: "Cobalt studio",
    help: "Bold electric-blue seamless backdrop, crisp studio flash, glossy and graphic.",
    prompt: "seamless electric cobalt-blue studio backdrop, crisp hard studio flash with a soft fill, glossy high-contrast color grade, clean graphic fashion-campaign look",
  },
  {
    id: "y2k",
    label: "Y2K flash",
    help: "Direct on-camera flash at night, slightly overexposed, playful and candid like a 2000s party photo.",
    prompt: "direct on-camera flash at night, slightly overexposed skin, deep black background, saturated pinks and chrome, candid playful Y2K party snapshot look",
  },
  {
    id: "golden",
    label: "Golden hour street",
    help: "Warm low sun on a city street, long shadows and glowing skin.",
    prompt: "warm low golden-hour sun on a city street, long soft shadows, glowing skin and warm highlights, gentle lens flare, natural film color grade",
  },
  {
    id: "pastel",
    label: "Pastel dream",
    help: "Soft pastel backdrop, airy diffused light, dreamy and sweet.",
    prompt: "soft lilac and baby-pink pastel backdrop, airy diffused window light, low contrast dreamy pastel color grade",
  },
  {
    id: "editorial",
    label: "Moody editorial",
    help: "Dark backdrop, one sculpted light, rich shadows like a magazine cover.",
    prompt: "dark charcoal backdrop, single sculpted key light from the side, rich deep shadows, moody high-fashion editorial color grade",
  },
] as const;

export function lookLine(id: string, fallback: string): string {
  const look = LOOKS.find((l) => l.id === id && l.prompt);
  return look ? look.prompt : fallback;
}
