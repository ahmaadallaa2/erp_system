import type { Tone } from "./types";

/* Green for the main series, navy steps for comparison and parts. Checked for contrast on white (3:1) and for colour
   vision deficiency; series also differ in dots, labels and position, never in colour alone. */
const COLORS: Record<Tone, string> = {
  main: "var(--color-green)",
  compare: "var(--color-navy-chart)",
  strong: "var(--color-navy-mid)",
};

export const toneColor = (tone: Tone): string => COLORS[tone];
