import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { LENGTH } from "./content";
import { EXIT } from "./stage/composition";
import type { Stage, State } from "./stage/stage";

gsap.registerPlugin(ScrollTrigger);

const BEFORE: Partial<State> = { shape: 0, head: 0, sealZ: 9.2, sealTurn: -0.5, sealShow: 0, gleam: 0, crack: 0, heat: 0, broken: 0, shock: 0, shake: 0 };

/** How long the seal stands whole after the stamp, so the mark of Wethaq can be read. In seconds. */
const HOLD = 1.05;

/** Scene 1, three seconds: the seal is stamped and shows its mark, cracks, and the thread runs out of the cracks into the hero. */
export function intro(stage: Stage, root: HTMLElement, done: () => void): gsap.core.Timeline {
  const s = stage.state;
  Object.assign(s, BEFORE);
  const lines = root.querySelectorAll("[data-line]"), rest = root.querySelectorAll("[data-after]");
  gsap.set(lines, { "--lit": 0 });
  gsap.set(rest, { autoAlpha: 0 });
  const t = gsap.timeline({ onComplete: done, defaults: { ease: "none" } });
  t.to(s, { sealShow: 1, duration: 0.1 }, 0)
    .to(s, { sealZ: 0, sealTurn: 0, duration: 0.34, ease: "power3.in" }, 0)
    .set(s, { shake: 1 }, 0.34).to(s, { shake: 0, duration: 0.3, ease: "power2.out" }, 0.34)
    .fromTo(s, { shock: 0 }, { shock: 1, duration: 0.6, ease: "power2.out" }, 0.34)
    .to(s, { gleam: 1, duration: 0.8, ease: "sine.inOut" }, 0.42)
    .to(s, { sealZ: 0.7, duration: HOLD + 0.3, ease: "sine.out" }, 0.4)
    .to(s, { heat: 1, duration: 0.12 }, HOLD + 0.36)
    .to(s, { crack: 2.1, duration: 0.3, ease: "power1.in" }, HOLD + 0.36)
    .to(s, { broken: 0.12, duration: 0.26, ease: "power1.in" }, HOLD + 0.48)
    .to(s, { broken: 1, duration: 0.85, ease: "power2.out" }, HOLD + 0.74)
    .to(s, { sealShow: 0, duration: 0.42, ease: "power1.in" }, HOLD + 0.86)
    .to(s, { head: 1, duration: 0.86, ease: "power1.inOut" }, HOLD + 0.68)
    .to(s, { shape: 1, duration: 1.02, ease: "power2.inOut" }, HOLD + 0.84);
  for (let i = 0; i < 4; i++) t.call(() => stage.tie(i), undefined, HOLD + 1.28 + i * 0.09);
  // The words are read from the right, so the light crosses them from the right. By line: letters stay joined.
  t.to(lines, { "--lit": 1, duration: 0.62, ease: "power2.out", stagger: 0.12 }, HOLD + 1.04)
    .to(rest, { autoAlpha: 1, duration: 0.34, stagger: 0.05 }, HOLD + 1.46);
  return t;
}

/**
 * One timeline for the whole page. Its unit is one screen of scrolling, so a number here is a place on the page. The
 * thread only ever moves along `shape`, the camera along `view`, and how much of the thread is there along `reach`.
 */
export function scroll(stage: Stage, root: HTMLElement): gsap.core.Timeline {
  const s = stage.state;
  const t = gsap.timeline({ defaults: { ease: "none", immediateRender: false }, scrollTrigger: { trigger: document.body, start: 0, end: "max", scrub: true } });
  type Key = keyof State;
  const go = (key: Key, from: number, to: number, start: number, end: number, ease = "none") => t.fromTo(s, { [key]: from }, { [key]: to, duration: end - start, ease }, start);

  // The hero leaves, the thread comes undone.
  go("shape", 1, 2, 0, EXIT);

  // Scene 3. The mess, and the thread that ties it.
  go("mess", 0, 1, 0.75, 1.75, "power1.out");
  go("shape", 2, 3, 2.35, 3.55, "power1.inOut");
  go("pull", 0, 1, 2.45, 3.75);

  // Scene 4. One deal. The camera follows the head of the thread, and each page is put together when it arrives.
  t.set(s, { reach: 1 }, 4.0);
  const at = [4.95, 6.05, 7.15, 8.25], built = ["b0", "b1", "b2", "b3"] as const;
  at.forEach((stop, i) => {
    const out = i ? stop - 0.62 : 4.2;
    go("reach", i + 1, i + 2, out - 0.1, stop - 0.22, "power1.inOut");
    go("view", i, i + 1, out, stop, "power2.inOut");
    go(built[i], 0, 1, stop - 0.34, stop + 0.24);
    t.call(() => { if (Math.abs(s.view - i - 1) < 0.4) stage.touch(i); }, undefined, stop - 0.16);
  });

  // Scene 5. The thread is the line under the question, and then the line of the answer.
  // The last page comes apart before the thread leaves it.
  go("b3", 1, 0, 8.98, 9.3);
  go("reach", 5, 6, 8.95, 9.5, "power1.in");
  go("view", 4, 5, 9.0, 10.0, "power2.inOut");
  go("shape", 3, 4, 9.12, 10.1, "power2.inOut");
  go("hum", 0, 1, 11.0, 11.12); go("hum", 1, 0, 11.3, 11.55);
  go("asked", 0, 1, 11.35, 11.8, "power2.inOut");
  go("shape", 4, 5, 11.35, 12.0, "power2.inOut");
  go("beads", 0, 1, 11.85, 12.3); go("veil", 0, 1, 11.85, 12.45);

  // Scene 6. The line goes on in front of the dashboard, past today, and into one decision.
  go("beads", 1, 0, 13.05, 13.2); go("veil", 1, 0, 13.05, 13.3);
  go("shape", 5, 6, 13.1, 13.95, "power2.inOut");
  go("view", 5, 6, 13.1, 13.95, "power2.inOut");
  go("b4", 0, 1, 13.4, 14.0);
  t.set(s, { reach: 7 }, 13.98);
  go("view", 6, 7, 14.45, 15.3, "power2.inOut");
  go("dash", 1, 0, 14.9, 15.25);
  go("reach", 7, 8, 15.15, 15.95, "power1.inOut");
  go("b5", 0, 1, 15.75, 16.2);

  // Scene 7. The knot is pulled tight, the seal closes over it.
  go("b5", 1, 0, 16.6, 16.92);
  go("view", 7, 8, 16.6, 17.4, "power2.inOut");
  go("shape", 6, 7, 16.6, 17.45, "power2.inOut");
  go("shape", 7, 8, 17.4, 17.8, "power3.in");
  t.set(s, { place: 1, crack: 2.1, gleam: 0, sealZ: 0, sealTurn: 0 }, 17.42);
  go("sealShow", 0, 1, 17.44, 17.62); go("broken", 1, 0, 17.44, 17.86, "power2.in");
  go("heat", 0, 1, 17.5, 17.7); go("heat", 1, 0, 17.88, 18.2, "power1.out");
  go("shock", 0, 1, 17.85, 18.25, "power2.out");
  go("shape", 8, 9, 17.84, 18.3, "power2.out");
  go("gleam", 0, 1, 17.95, 18.35, "sine.inOut");

  t.fromTo(root.querySelector(".land-ask__name"), { "--away": 1 }, { "--away": 0, duration: 0.15 }, 11.35);

  words(t, root);
  t.set({}, {}, LENGTH);
  return t;
}

/** `data-show="in, out"` in screens. Lines are lit from the right, one after the other; the rest fades. Letters stay joined. */
function words(t: gsap.core.Timeline, root: HTMLElement): void {
  for (const act of root.querySelectorAll<HTMLElement>("[data-show]")) {
    const [start, end] = act.dataset.show!.split(",").map(Number);
    const lines = act.querySelectorAll("[data-lit]"), rest = act.querySelectorAll("[data-fade]"), spoken = act.querySelectorAll("[data-say]");
    t.set(act, { visibility: "visible" }, start);
    if (lines.length) t.fromTo(lines, { "--lit": 0 }, { "--lit": 1, duration: 0.22, stagger: 0.07 }, start);
    if (rest.length) t.fromTo(rest, { opacity: 0 }, { opacity: 1, duration: 0.18, stagger: 0.05 }, start + 0.18);
    if (spoken.length) t.fromTo(spoken, { opacity: 0 }, { opacity: 1, duration: 0.012, stagger: 0.62 / spoken.length }, start);
    if (!lines.length && !rest.length && !spoken.length) t.fromTo(act, { opacity: 0 }, { opacity: 1, duration: 0.15 }, start);
    if (end) t.fromTo(act, { opacity: 1 }, { opacity: 0, duration: 0.16 }, end - 0.16).set(act, { visibility: "hidden" }, end);
  }
  // The bar steps aside while the words of the hero pass under it. At the end the seal is the only button.
  const bar = root.querySelector(".land-top");
  t.fromTo(bar, { autoAlpha: 1 }, { autoAlpha: 0, duration: 0.1 }, 0.1).fromTo(bar, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.15 }, 1.1);
  t.fromTo(root.querySelector(".land-top [data-demo]"), { autoAlpha: 1 }, { autoAlpha: 0, duration: 0.2 }, 17.3);
}
