import { gsap } from "gsap";
import { Glide, Scroller } from "./glide";
import { Stage } from "./stage/stage";
import { intro, RESTS, story } from "./timeline";

interface Options {
  /** Play the opening. It is left out for someone who comes back to a place further down. */
  opening: boolean;
  onLost: () => void;
}

/**
 * Runs the page on a canvas that already has a WebGL2 context, over the words in `root`. It knows nothing of React.
 * Returns what ends it. `data-mode` on `root` says where it is: `intro`, then `live` (landing.css reads it).
 */
export function mountFilm(root: HTMLElement, canvas: HTMLCanvasElement, gl: WebGL2RenderingContext, { opening, onLost }: Options): () => void {
  const stage = new Stage(canvas, gl, root);
  const end = new AbortController();
  const on = { signal: end.signal, passive: true };
  const hero = root.querySelector<HTMLElement>(".land-hero")!;
  // Everything that GSAP writes on the words is taken back at the end.
  const tweens = gsap.context(() => {});

  const live = () => {
    if (end.signal.aborted || stage.before) return;
    root.dataset.mode = "live";
    let film!: gsap.core.Timeline;
    tweens.add(() => { film = story(stage, root); });
    const glide = new Glide(RESTS), scroller = new Scroller(glide, end.signal);
    // One clock: the film moves on, the timeline puts the numbers and the words there, and the stage draws them.
    stage.before = (dt) => {
      scroller.step(dt);
      film.time(glide.at);
      stage.drag(glide.speed, dt);
      hero.style.transform = `translate3d(0, ${-glide.at * 100}svh, 0)`;
      hero.style.visibility = glide.at > 1.2 ? "hidden" : "";
    };
    if (import.meta.env.DEV) Object.assign(window, { glide, scroller });
  };

  const begin = () => {
    if (end.signal.aborted) return;
    if (opening) {
      root.dataset.mode = "intro";
      let film!: gsap.core.Timeline;
      tweens.add(() => { film = intro(stage, root, live); });
      const skip = () => { if (film.progress() < 1) film.progress(1); };
      root.querySelector(".land-skip")!.addEventListener("click", skip, on);
      for (const by of ["keydown", "wheel", "touchmove"]) addEventListener(by, skip, { ...on, once: true });
      if (import.meta.env.DEV) Object.assign(window, { film });
    } else live();

    addEventListener("pointermove", (e) => { for (const p of e.getCoalescedEvents?.() ?? [e]) stage.point(p.clientX, p.clientY); }, on);
    addEventListener("pointerdown", (e) => stage.place(e.clientX, e.clientY), on);
    let wide = innerWidth;
    addEventListener("resize", () => {
      // The address bar of a phone changes the height all the time; the stage has the largest height and does not care.
      if (innerWidth === wide && matchMedia("(pointer: coarse)").matches) return;
      wide = innerWidth;
      stage.resize();
    }, on);

    // Not only when idle: a slow phone that draws all the time is never idle.
    const later = () => { if (!end.signal.aborted) void stage.loadRest(); };
    if ("requestIdleCallback" in window) requestIdleCallback(later, { timeout: 1200 });
    else setTimeout(later, 300);

    // The seal at the end is the button, and it answers the pointer and the keyboard.
    const seal = root.querySelector(".land-seal")!;
    for (const by of ["pointerenter", "focus"]) seal.addEventListener(by, () => { stage.hover = true; }, on);
    for (const by of ["pointerleave", "blur"]) seal.addEventListener(by, () => { stage.hover = false; }, on);

    const visible = () => (document.hidden ? stage.stop() : stage.start());
    document.addEventListener("visibilitychange", visible, on);
    visible();
  };

  canvas.addEventListener("webglcontextlost", () => { if (!end.signal.aborted) onLost(); }, on);
  Promise.all([stage.load(), document.fonts.ready]).then(begin).catch(() => { if (!end.signal.aborted) onLost(); });
  // For a script that looks at one place of the page (frontend/README.md).
  if (import.meta.env.DEV) Object.assign(window, { scene3d: stage, });

  return () => {
    end.abort();
    tweens.revert();
    hero.removeAttribute("style");
    stage.dispose();
  };
}
