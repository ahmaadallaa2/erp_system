/** Scene 1 in seconds from its first frame. */
export const STROKES_START = 0.45;
export const STROKES_LOCK = 1.7;
export const DIAMOND_START = 1.05;
/** The diamond arrives last and closes the bond; the wave starts here. */
export const LOCK = 2.05;
/** How fast the wave crosses the field, in columns per second. */
export const WAVE_SPEED = 26;
/** A time at which everything has settled: the pose of the still frame. */
export const FINISHED = 600;

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const progress = (t: number, from: number, to: number) => clamp01((t - from) / (to - from));
/** Slow to leave and quick at the end, like a magnet. */
export const pull = (x: number) => {
  const y = x ** 1.6;
  return y * y * (3 - 2 * y);
};
