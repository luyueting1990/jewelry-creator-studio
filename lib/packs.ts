/** One-time packs. Each keeps the price at or above ~$0.85 a shoot, over the ~$0.35–0.65 it costs to run. */
export const PACKS = [
  { id: "small", credits: 5, priceCents: 500, name: "5 shoots" },
  { id: "medium", credits: 15, priceCents: 1300, name: "15 shoots", note: "Save 13%" },
  { id: "large", credits: 40, priceCents: 3400, name: "40 shoots", note: "Save 15%" },
] as const;
export type PackId = (typeof PACKS)[number]["id"];

export const dollars = (cents: number) => `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;
