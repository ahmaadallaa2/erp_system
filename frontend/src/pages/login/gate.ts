import { gsap } from "gsap";
import { PerspectiveCamera, Scene, WebGLRenderer } from "three";
import { Dust } from "../landing/stage/extras";
import { Finish } from "../landing/stage/finish";
import { Pace } from "../landing/stage/pace";
import { Pluck } from "../landing/stage/pluck";
import { crackAngles, Seal } from "../landing/stage/seal";
import { between, emptyPose, type Knot, pose, type Pose } from "../landing/stage/spline";
import { Thread } from "../landing/stage/thread";

export interface Gate {
  /** The page waits for the server: the thread is pulled tight and light shows in the cracks of the seal. */
  busy: (on: boolean) => void;
  /** The server said no: the thread is plucked and the seal trembles. */
  refuse: () => void;
  /** The server said yes: the seal is closed and shines. At once, because the page is about to be left. */
  accept: () => void;
  /** The place of the picture changed, for example with the language. */
  fit: () => void;
  dispose: () => void;
}

interface Options {
  /** The seal stands in the middle of it. */
  place: HTMLElement;
  /** One picture, for someone who wants no movement. */
  still: boolean;
  onReady: () => void;
  onLost: () => void;
}

const FOV = 30, FAR = 12, HALF = FAR * Math.tan((FOV * Math.PI) / 360);
/** Seconds without a touch before the drawing stops: a login page can stand open for a day. */
const AWAKE = 30;

/** The bow behind the seal, in units of the seal, from the side of the form. `v`: the cord comes from above and leaves below, beside the form and never under it. */
const bow = (v: boolean): [number, number, number][] => [
  ...(v ? [[2.3, 6.4, -3], [1.75, 2.6, -1.3]] : [[10, 2.4, -3], [5.2, 0.2, -1.2]]) as [number, number, number][],
  [v ? 1.35 : 2.4, v ? 0.75 : -0.35, -0.6], [0, 0.05, -0.45], [-1.9, 1.0, -0.35], [-2.75, 0.4, -0.2], [-1.8, -0.35, -0.3], [0, 0.05, -0.4],
  [1.8, 0.75, -0.35], [2.6, -0.1, -0.2], [1.7, -0.6, -0.3], [0, -0.05, -0.45],
  ...(v ? [[-1.7, -1.35, -0.6], [-2.5, -3, -1.3], [-3.3, -6.6, -3]] : [[-2.4, -0.45, -0.6], [-5.2, 0.1, -1.2], [-10, 2.4, -3]]) as [number, number, number][],
];
/** The same cord pulled tight. */
const pulled = (v: boolean): [number, number, number][] => v
  ? [[1.7, 6.4, -2.4], [0.62, 2.4, -1], [0, 0, -0.45], [-0.62, -2.4, -1], [-1.7, -6.4, -2.4]]
  : [[10, 0.7, -2.4], [4, 0.2, -1], [0, 0, -0.45], [-4, -0.2, -1], [-10, -0.7, -2.4]];

/** The seal and the thread of the public page, beside the form of the pages before signing in. It knows nothing of React. */
export function mountGate(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext, { place, still, onReady, onLost }: Options): Gate {
  const small = canvas.clientWidth < 900;
  const renderer = new WebGLRenderer({ canvas, context: gl, antialias: true });
  renderer.autoClear = false;
  const scene = new Scene(), camera = new PerspectiveCamera(FOV, 1, 0.5, 60), uPass = { value: 0 };
  const thread = new Thread(small ? 700 : 1000, crackAngles(), uPass), seal = new Seal(uPass, small ? 768 : 1024), dust = new Dust(small ? 60 : 200, uPass);
  const finish = new Finish(), pluck = new Pluck(), pace = new Pace(), line = emptyPose();
  camera.position.z = FAR;
  scene.add(dust.points, thread.core, thread.soft, seal.group, seal.shock);
  thread.uniforms.uFocus.value = 11.4; thread.uniforms.uBlur.value = 0.014;
  dust.uniforms.uShow.value = 0.8;

  const s = still
    ? { head: 1, show: 1, broken: 0, heat: 0, gleam: 1, shock: 0, tight: 0, hum: 0, shake: 0 }
    : { head: 0, show: 0, broken: 1, heat: 0, gleam: 0, shock: 0, tight: 0, hum: 0, shake: 0 };
  let loose: Pose, tense: Pose, middle = [0, 0], size = 1, w = 1, h = 1;
  let time = 0, last = 0, frame = 0, asleep = 0, over = false;
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 }, swing = { x: 0, y: 0 };
  const end = new AbortController(), on = { signal: end.signal, passive: true };

  const apply = () => {
    renderer.setPixelRatio(pace.ratio);
    renderer.setSize(w, h, false);
    finish.size(w * pace.ratio, h * pace.ratio);
    thread.uniforms.uPixel.value = (2 * HALF) / FAR / (h * pace.ratio);
    dust.uniforms.uScale.value = (h * pace.ratio * FAR) / (2 * HALF);
  };

  const fit = () => {
    if (over) return;
    w = canvas.clientWidth || 1; h = canvas.clientHeight || 1;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    pace.ratio = Math.min(devicePixelRatio, small ? 2 : 1.75);
    apply();
    const all = canvas.getBoundingClientRect(), box = place.getBoundingClientRect(), unit = (2 * HALF) / h;
    middle = [(box.left - all.left + box.width / 2 - w / 2) * unit, (h / 2 - (box.top - all.top + box.height / 2)) * unit];
    size = Math.min((box.width / 2) * unit / 2.75, (box.height / 2) * unit / 1.55, 1.25);
    // Beside the form the cord runs down the window, and above it, on a phone, across.
    const down = box.width < w * 0.8, to = middle[0] > 0 ? -1 : 1, thick = down ? 0.021 : 0.03;
    const make = (points: [number, number, number][], light: number) => pose(points.map(([x, y, z], i): Knot => {
      const last_ = i === 0 || i === points.length - 1;
      return [middle[0] + x * to * size, middle[1] + y * size, z * size, thick * 1.3, thick, last_ ? 0.7 : light];
    })).pose;
    loose = make(bow(down), 1); tense = make(pulled(down), 1);
    finish.spot(middle[0] / (2 * HALF * camera.aspect) + 0.5, middle[1] / (2 * HALF) + 0.5);
    draw(0); // now: a canvas with a new size is empty
  };

  function draw(dt: number): void {
    time += dt;
    between(loose, tense, s.tight, 0, line);
    pluck.step(dt);
    const follow = 1 - Math.exp(-dt * 3.5);
    pointer.sx += (pointer.x - pointer.sx) * follow; pointer.sy += (pointer.y - pointer.sy) * follow;
    camera.position.set(pointer.sx * 0.16, pointer.sy * 0.1, FAR);
    camera.lookAt(pointer.sx * 0.05, pointer.sy * 0.03, 0);
    camera.updateMatrixWorld();
    thread.write(line, pluck, time, 1 - s.tight * 0.8, s.hum);
    thread.uniforms.uTime.value = time;
    thread.uniforms.uHead.value = s.head >= 0.9995 ? 1.001 : s.head;
    thread.core.visible = thread.soft.visible = s.head > 0.001;
    dust.uniforms.uTime.value = time;
    seal.group.visible = s.show > 0.002;
    seal.shock.visible = s.shock > 0.001 && s.shock < 0.999;
    if (seal.group.visible) {
      seal.break(s.broken);
      pluck.at(0.5, swing);
      const x = middle[0] + swing.x * 0.35, y = middle[1] + swing.y * 0.35 + Math.sin(time * 0.6) * 0.03 * (1 - s.tight);
      seal.group.position.set(x, y, 0.45 * size);
      seal.shock.position.set(x, y, 0.2);
      seal.group.rotation.set(-0.1 - pointer.sy * 0.16, 0.12 + pointer.sx * 0.34, Math.sin(s.shake * Math.PI * 6) * (1 - s.shake) * 0.07);
      seal.group.scale.setScalar(1.32 * size * (1 - s.tight * 0.035));
      seal.uniforms.uShow.value = s.show; seal.uniforms.uCrack.value = 2.1; seal.uniforms.uHeat.value = s.heat; seal.uniforms.uGleam.value = s.gleam;
    }
    seal.shockUniforms.uGrow.value = s.shock;
    finish.frame(renderer, scene, camera, uPass);
  }

  const loop = (now: number) => {
    const dt = (now - last) / 1000;
    last = now;
    asleep += dt;
    if (asleep > AWAKE) { frame = 0; return; }
    if (pace.count(dt)) apply();
    draw(Math.min(dt, 0.05));
    frame = requestAnimationFrame(loop);
  };
  const wake = () => {
    asleep = 0;
    if (frame || still || over || document.hidden) return;
    last = performance.now();
    pace.rest();
    frame = requestAnimationFrame(loop);
  };
  const stop = () => { cancelAnimationFrame(frame); frame = 0; };

  const move = (to: Partial<typeof s>, duration: number, ease: string) => { wake(); gsap.to(s, { ...to, duration, ease, overwrite: "auto" }); };

  fit();
  const watch = new ResizeObserver(fit);
  watch.observe(canvas);
  canvas.addEventListener("webglcontextlost", () => { if (!over) onLost(); }, on);
  if (!still) {
    // The thread runs in and the seal closes over it, as at the end of the public page. The form does not wait for it.
    gsap.timeline()
      .to(s, { head: 1, duration: 1.25, ease: "power1.inOut" }, 0.1)
      .to(s, { show: 1, duration: 0.3 }, 0.35).to(s, { broken: 0, duration: 0.85, ease: "power2.inOut" }, 0.35)
      .to(s, { shock: 1, duration: 0.8, ease: "power2.out" }, 1.16)
      .to(s, { gleam: 1, duration: 1, ease: "sine.inOut" }, 1.25);
    addEventListener("pointermove", (e) => {
      wake();
      const x = (e.clientX / innerWidth) * 2 - 1, y = 1 - (e.clientY / innerHeight) * 2;
      const all = canvas.getBoundingClientRect();
      if (s.head > 0.98 && e.clientY < all.bottom) pluck.touch(line, camera, ((e.clientX - all.left) / w) * 2 - 1, 1 - ((e.clientY - all.top) / h) * 2, (x - pointer.x) * 0.8, (y - pointer.y) * 0.8);
      pointer.x = x; pointer.y = y;
    }, on);
    addEventListener("keydown", wake, on);
    document.addEventListener("visibilitychange", () => (document.hidden ? stop() : wake()), on);
    wake();
  }
  onReady();
  if (import.meta.env.DEV) Object.assign(window, { gate: { state: s, draw, stop } });

  return {
    fit,
    busy: (yes) => {
      if (still) return;
      if (yes) { move({ tight: 1, hum: 0.1 }, 0.55, "power2.out"); move({ broken: 0.06, heat: 0.75 }, 0.3, "power1.out"); }
      else { move({ tight: 0, hum: 0 }, 1.1, "sine.inOut"); move({ broken: 0, heat: 0 }, 0.35, "power1.inOut"); }
    },
    refuse: () => {
      if (still) return;
      wake();
      pluck.push(0.42, 6, 3); pluck.push(0.6, -5, -3);
      gsap.fromTo(s, { shake: 0 }, { shake: 1, duration: 0.6, ease: "power1.out" });
    },
    accept: () => {
      if (still) return;
      gsap.killTweensOf(s);
      Object.assign(s, { head: 1, show: 1, broken: 0, heat: 0, hum: 0, tight: 1, gleam: 0.5, shock: 0.35 });
      wake();
    },
    dispose: () => {
      over = true;
      stop();
      gsap.killTweensOf(s);
      end.abort();
      watch.disconnect();
      renderer.dispose();
    },
  };
}
