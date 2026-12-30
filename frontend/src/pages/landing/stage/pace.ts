const DOWN = 0.25, LEAST = 0.85;

/**
 * How many pixels a scene draws. A device that cannot keep up gets fewer, step by step. When a step does not help, the
 * pixels are not what holds it: a laptop that saves its battery draws 30 frames whatever we do. Then it gets them back.
 */
export class Pace {
  ratio = 1;
  private seen = 0;
  private spent = 0;
  /** The mean time of a frame before the last step down. */
  private slower = 0;
  private even = false;

  /** After something that takes time once, such as a new page of pictures. */
  rest(): void { this.seen = 0; }

  /** Counts a frame. True: `ratio` is another one now. */
  count(dt: number): boolean {
    if (dt > 0.25 || this.even) return false;
    if (++this.seen < 40) { this.spent = 0; return false; }
    this.spent += dt;
    if (this.seen < 100) return false;
    const mean = this.spent / 61;
    this.seen = 0;
    if (this.slower && mean > this.slower * 0.88) { this.ratio += DOWN; this.even = true; return true; }
    this.slower = 0;
    if (mean <= 1 / 48 || this.ratio - DOWN < LEAST) return false;
    this.slower = mean;
    this.ratio -= DOWN;
    return true;
  }
}
