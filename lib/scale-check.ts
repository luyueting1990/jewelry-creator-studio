import { AVERAGE_EAR_HEIGHT_MM } from "./brief";

/** A box from Gemini object detection: [ymin, xmin, ymax, xmax], each 0–1000. */
export type Box = [number, number, number, number];

export const SCALE_TOLERANCE = 0.2; // flag shots more than 20% off

export type ScaleResult = {
  expected: number; // earring length ÷ ear height, from the real mm size
  measured: number; // the same ratio, measured in the shot
  errorPct: number;
  flagged: boolean;
};

const height = (b: Box) => b[2] - b[0];

/**
 * Compares the earring's length with the ear's height in the shot. Using a ratio of two
 * things in the same photo means camera distance and crop don't matter.
 */
export function checkScale(earring: Box, ear: Box, lengthMm: number): ScaleResult | null {
  if (height(ear) <= 0 || height(earring) <= 0) return null;
  const expected = lengthMm / AVERAGE_EAR_HEIGHT_MM;
  const measured = height(earring) / height(ear);
  const error = Math.abs(measured / expected - 1);
  return {
    expected: round(expected),
    measured: round(measured),
    errorPct: Math.round(error * 100),
    flagged: error > SCALE_TOLERANCE,
  };
}

const round = (n: number) => Math.round(n * 100) / 100;
