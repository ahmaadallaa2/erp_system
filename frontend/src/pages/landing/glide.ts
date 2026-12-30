import { LENGTH } from "./content";

/** A range of the film, in screens, where a scene is complete and nothing is on its way. */
export type Rest = [from: number, to: number];

/** How stiff the pull towards the goal is, per second. Lower is heavier. */
const PULL = 5.6;
/** Screens a second at which the film runs when the visitor pushes it, and when it goes on by itself to a rest. */
const RUN = 1.45, WALK = 1.0;
/** One push of a wheel leads the film by this many screens at most, so a hard flick does not throw scenes away. */
const LEAD = 1.15;
/** Seconds without a push before the film goes on to a rest. */
const WAIT = 0.17;

/**
 * Where the film is. The scrollbar only sets the goal; the film follows it with weight: it starts and stops softly and
 * never faster than the eye can follow. It is a number with a fraction, not a scroll position, because a browser rounds
 * that to whole pixels, and one pixel of scrolling can be several pixels of the scene.
 *
 * It knows nothing of the page, so it can be tested. `Scroller` ties it to the window.
 */
export class Glide {
  at = 0;
  /** Screens a second. */
  speed = 0;
  private free = 0;
  private aim: number | null = null;
  private way = 1;
  private idle = Infinity;
  private limit = RUN;
  held = false;

  constructor(private rests: Rest[]) {}

  get goal(): number {
    if (this.aim === null) return this.free;
    return this.way > 0 ? Math.max(this.aim, this.free) : Math.min(this.aim, this.free);
  }

  /** The visitor pushes the film on, or back, by a number of screens. `tail`: the push is only running out. */
  push(by: number, tail = false): void {
    if (!by) return;
    const way = Math.sign(by), turns = way !== this.way;
    if (tail && this.aim !== null) return;
    if (!tail) this.idle = 0;
    if (turns) this.aim = null;
    // From where the film is when it turns or was going on by itself, and else from where it was sent.
    const from = turns || (this.free - this.at) * way < 0 ? this.at : this.free;
    this.way = way;
    this.free = clamp(Math.max(this.at - LEAD, Math.min(this.at + LEAD, from + by)));
  }

  /** The page itself was scrolled: by a finger, the scrollbar, a key or a link. */
  send(to: number): void {
    this.way = Math.sign(to - this.goal) || this.way;
    this.free = clamp(to);
    this.aim = null;
    this.idle = 0;
  }

  jump(to: number): void {
    this.at = this.free = clamp(to);
    this.speed = 0;
    this.aim = null;
    this.idle = Infinity;
  }

  step(dt: number): void {
    this.idle += dt;
    if (this.held) this.idle = 0;
    if (this.aim === null && this.idle > WAIT && this.idle < Infinity) this.settle();
    const far = this.goal - this.at;
    // A long way, such as the link to the end, is a fast ride and not a long wait.
    const most = (this.aim === null ? RUN : WALK) + 1.7 * Math.max(0, Math.abs(far) - LEAD);
    this.limit += (most - this.limit) * (1 - Math.exp(-dt * 5));
    // A critically damped spring, solved and not stepped, so it is the same at 60 and at 120 frames a second.
    const reach = (2 * this.limit) / PULL, off = -Math.max(-reach, Math.min(reach, far));
    const turn = (this.speed + PULL * off) * dt, fall = Math.exp(-PULL * dt);
    this.at = clamp(this.at + (off + turn) * fall - off);
    this.speed = (this.speed - PULL * turn) * fall;
    if (Math.abs(this.goal - this.at) < 2e-5 && Math.abs(this.speed) < 2e-4) { this.at = this.free = this.goal; this.speed = 0; this.aim = null; }
  }

  /** Nobody pushes any more. Between two rests the film goes on to the next one in the direction it was going. */
  private settle(): void {
    const { free, rests } = this;
    this.idle = Infinity;
    const n = rests.findIndex(([, to], i) => i < rests.length - 1 && free > to && free < rests[i + 1][0]);
    if (n < 0) return;
    const a = rests[n][1], b = rests[n + 1][0], gone = (free - a) / (b - a);
    // The lightest touch goes back.
    this.way = this.way > 0 ? (gone > 0.02 ? 1 : -1) : (gone < 0.98 ? -1 : 1);
    this.aim = this.way > 0 ? b : a;
    this.free = this.at;
  }
}

const clamp = (at: number) => Math.max(0, Math.min(LENGTH, at));

/** Ties the film to the window: the page is as long as the film, and its scrollbar shows the goal. */
export class Scroller {
  private set = 0;
  private long = 1;
  private peak = 0;
  private wheeled = 0;

  constructor(readonly glide: Glide, signal: AbortSignal) {
    const on = { signal, passive: true };
    this.measure();
    glide.jump(scrollY / this.long);
    this.set = scrollY;
    addEventListener("wheel", (e) => this.wheel(e), { signal, passive: false });
    addEventListener("touchstart", () => { glide.held = true; }, on);
    for (const by of ["touchend", "touchcancel"]) addEventListener(by, (e) => { if (!(e as TouchEvent).touches.length) glide.held = false; }, on);
    // The scrollbar itself, where it has a place of its own.
    addEventListener("mousedown", (e) => { if (e.clientX >= document.documentElement.clientWidth) glide.held = true; }, on);
    addEventListener("mousemove", (e) => { if (!e.buttons) glide.held = false; }, on);
    addEventListener("resize", () => this.measure(), on);
  }

  private measure(): void {
    this.long = Math.max(1, document.documentElement.scrollHeight - innerHeight) / LENGTH;
  }

  private wheel(e: WheelEvent): void {
    if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    e.preventDefault();
    const by = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? innerHeight : 1);
    // A trackpad goes on after the fingers left it, weaker and weaker. That is not a push any more.
    const size = Math.abs(by);
    if (e.timeStamp - this.wheeled > 150) this.peak = 0;
    this.wheeled = e.timeStamp;
    const tail = this.peak > 20 && size < this.peak * 0.15;
    this.peak = Math.max(this.peak, size);
    this.glide.push((by * 0.85) / this.long, tail);
    this.show();
  }

  /** The scrollbar goes to the goal. Nothing of the page moves with it, so it may jump. */
  private show(): void {
    const to = this.glide.goal * this.long;
    if (Math.abs(to - this.set) < 1) return;
    scrollTo({ top: to, behavior: "instant" });
    this.set = scrollY;
  }

  step(dt: number): void {
    if (Math.abs(scrollY - this.set) > 1.5) {
      this.set = scrollY;
      this.glide.send(scrollY / this.long);
    }
    this.glide.step(dt);
    if (!this.glide.held) this.show();
  }

  jump(to: number): void { this.glide.jump(to); this.show(); }
}
