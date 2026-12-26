import { PerspectiveCamera, Scene, Vector2, Vector3, WebGLRenderer } from "three";
import { followChapters, poseAt, type Chapter } from "./chapters";
import { readColors } from "./colors";
import { createField } from "./field";
import { createMark } from "./mark";
import { clamp01, FINISHED, LOCK, progress, STROKES_START, WAVE_SPEED } from "./timeline";

const MAX_PIXEL_RATIO = 1.5;

/** The word and the mark together, in columns: the picture that has to fit into the place the page gives it. */
const PICTURE = { width: 50, height: 41 };
const PICTURE_FOV = (26 * Math.PI) / 180;
const DISTANCE = PICTURE.height / 2 / Math.tan(PICTURE_FOV / 2);

/**
 * How the camera looks at each shape. `pitch` is the angle down to the field: steep enough to read the word, flat
 * enough for bars to stand, and between the two to see all nine towers of an option. `middle` is the middle of the picture, in columns above the middle of the field.
 */
const VIEW = {
  word: { pitch: (50 * Math.PI) / 180, middle: 9.6 },
  chart: { pitch: (29 * Math.PI) / 180, middle: 7.6 },
  options: { pitch: (40 * Math.PI) / 180, middle: 5.4 },
};

const MARK_SIZE = 16;
/** The middle of the mark, measured like `middle`, and how far it rises out of the picture for the other shapes. */
const MARK_ABOVE = 20.5;
const MARK_LEAVES = 34;

/** Nobody scrolls for this many seconds: the stones come to rest and the drawing stops until the next scroll. */
const REST_FROM = 20;
const REST_BY = 24;

/** How many frames are averaged to judge the device, and the averages (ms) at which the scene asks for less. */
const SAMPLE = 20;
const FEWER_PIXELS_ABOVE = 24;
const STILL_ABOVE = 45;

export interface SceneOptions {
  /** An empty element of the page: the picture is centred on it and fits into it, in either direction of the text. */
  place: HTMLElement;
  /** The sections of the page from top to bottom, and what the columns show beside each. */
  chapters: Chapter[];
  /** Play the opening. Without it the scene starts in its finished pose. */
  opening: boolean;
  /** A still frame of the finished pose for each chapter and no loop, for prefers-reduced-motion. */
  still: boolean;
  /** The first frame is on the canvas. */
  onReady: () => void;
  /** The browser took the WebGL context away. */
  onLost: () => void;
}

export interface SceneHandle {
  /** Another page stands beside the scene now. */
  show: (chapters: Chapter[]) => void;
  /** Waves run over the field for as long as it is on. */
  busy: (on: boolean) => void;
  dispose: () => void;
}

/** A part of the way from one value to another, and all of it at the end. */
const toward = (from: number, to: number, part: number) => (Math.abs(to - from) < 0.0005 ? to : from + (to - from) * part);

/** Seconds between two waves while the page waits. */
const WAVE_EVERY = 1.5;

/**
 * Draws the scene on a canvas that already has a WebGL2 context (openContext) and returns its handle.
 * It draws only while the tab is visible and the canvas is on the screen. The caller releases the context.
 */
export function mountScene(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext, options: SceneOptions): SceneHandle {
  const { place, onReady, onLost } = options;
  let { chapters } = options;
  const colors = readColors();
  const renderer = new WebGLRenderer({ canvas, context: gl });
  renderer.setClearColor(colors.ink);

  const camera = new PerspectiveCamera(30, 1, 10, 400);
  const up = new Vector3();
  const back = new Vector3();
  const markAt = new Vector3();
  const mark = createMark(colors, MARK_SIZE);
  // The wave starts under the mark, as it stands beside the word.
  const waveFrom = new Vector2(0, -MARK_ABOVE * Math.sin(VIEW.word.pitch));
  const field = createField(colors, waveFrom, WAVE_SPEED, markAt);
  const reader = followChapters(canvas);

  const scene = new Scene();
  scene.add(field.mesh, mark.group);

  let still = options.still;
  let clock = still || !options.opening ? FINISHED : 0;
  let drift = 0;
  let last = 0;
  let stirred = 0;
  let request = 0;
  let onScreen = true;
  let ready = false;
  let stopped = false;
  let maxRatio = MAX_PIXEL_RATIO;
  let sampled = 0;
  let sampleTime = 0;

  const offset = new Vector2();
  let fit = 0;
  let raised = 0;
  let choice = 0;
  let waiting = false;
  /** Seconds since the last wave of a waiting page; negative when none runs. */
  let wave = -1;
  let rtl = document.documentElement.dir === "rtl";
  let grown = 1;

  /** Turns the camera for the shape, and aims it so that the picture sits in `place`. */
  function aim(ease: number) {
    const view = (key: "pitch" | "middle") => {
      const standing = VIEW.chart[key] + (VIEW.options[key] - VIEW.chart[key]) * choice;
      return VIEW.word[key] + (standing - VIEW.word[key]) * raised;
    };
    const pitch = view("pitch");
    up.set(0, Math.cos(pitch), -Math.sin(pitch));
    back.set(0, Math.sin(pitch), Math.cos(pitch));
    camera.position.copy(up).multiplyScalar(view("middle")).addScaledVector(back, DISTANCE);
    camera.rotation.x = -pitch;
    // The mark stands above the field, behind the word, and always faces the camera.
    markAt.copy(up).multiplyScalar(MARK_ABOVE + MARK_LEAVES * raised);
    mark.group.position.copy(markAt);
    mark.group.quaternion.copy(camera.quaternion);
    mark.group.visible = raised < 0.99;

    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const c = canvas.getBoundingClientRect();
    const p = place.getBoundingClientRect();
    const x = p.left + p.width / 2 - c.left - width / 2;
    const y = p.top + p.height / 2 - c.top - height / 2;
    const size = Math.min(p.height, (p.width * PICTURE.height) / PICTURE.width) || height;
    offset.set(offset.x + (x - offset.x) * ease, offset.y + (y - offset.y) * ease);
    fit += (size - fit) * ease;
    camera.aspect = width / height;
    camera.fov = (2 * Math.atan((Math.tan(PICTURE_FOV / 2) * height) / fit) * 180) / Math.PI;
    camera.setViewOffset(width, height, -offset.x, -offset.y, width, height);
  }

  /** What the columns should show for the reader's position; a still scene shows one shape or the other. */
  const wanted = () => poseAt(chapters, still ? Math.round(reader.position()) : reader.position());

  /** `ease` is the part of the way to the reader's position that this frame covers; 1 jumps there. */
  function draw(ease: number) {
    if (!ready) ease = 1;
    const goal = wanted();
    raised = toward(raised, goal.raised, ease);
    choice = toward(choice, goal.options, ease);
    aim(ease);
    mark.update(clock);
    const flash = still || clock < LOCK ? 0 : Math.exp(-(clock - LOCK) * 2.2);
    field.update(drift, clock - LOCK, 0.35 * progress(clock, 0, STROKES_START) + 0.65 * progress(clock, LOCK - 0.1, LOCK + 0.1) + 1.4 * flash);
    field.wave(wave);
    field.shape(raised, choice, 1 - (1 - grown) ** 3, rtl);
    renderer.render(scene, camera);
    if (!ready) {
      ready = true;
      onReady();
    }
  }

  function resize() {
    renderer.setPixelRatio(Math.min(devicePixelRatio, maxRatio));
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  }

  /** A device that cannot keep up gets fewer pixels first, and then the still frames. */
  function judge(ms: number) {
    sampled++;
    sampleTime += ms;
    if (sampled < SAMPLE) return;
    const average = sampleTime / sampled;
    sampled = sampleTime = 0;
    if (average > FEWER_PIXELS_ABOVE && maxRatio > 1) {
      maxRatio = 1;
      resize();
    } else if (average > STILL_ABOVE) {
      still = true;
      clock = FINISHED;
      grown = 1;
    }
  }

  function frame(now: number) {
    request = 0;
    // A long pause (a slow frame, another tab) does not skip a part of the scene.
    const passed = Math.min((now - last) / 1000, 0.1);
    judge(Math.min(now - last, 100)); // one hitch does not judge a device
    last = now;
    clock += passed;
    drift += passed * (1 - progress(now - stirred, REST_FROM * 1000, REST_BY * 1000));
    grown = clamp01(grown + passed / 0.9);
    if (wave >= 0) wave += passed;
    if (wave > WAVE_EVERY) wave = waiting ? 0 : wave > 4 ? -1 : wave;
    draw(still ? 1 : 1 - Math.exp(-passed * 9));
    if (waiting || now - stirred < REST_BY * 1000) wake();
  }

  function wake() {
    if (still || stopped || request || !onScreen || document.hidden) return;
    request = requestAnimationFrame(frame);
  }

  /** Something changed: draw again, for a while or, without a loop, once. */
  function stir() {
    const now = performance.now();
    stirred = now;
    if (still) {
      request ||= requestAnimationFrame(() => {
        request = 0;
        if (!stopped) draw(1);
      });
    } else if (!request) {
      last = now;
      wake();
    }
  }

  /** The tab or the canvas came into view or left it. */
  function look() {
    if (still) return;
    if (!document.hidden && onScreen) return stir();
    cancelAnimationFrame(request);
    request = 0;
  }

  function scrolled() {
    if (!still) return stir();
    const goal = wanted();
    if (goal.raised !== raised || goal.options !== choice) stir();
  }

  const resized = new ResizeObserver(() => {
    resize();
    reader.measure(chapters);
    draw(1); // setSize clears the canvas: draw in the same frame, so it does not blink
    if (!still) stir();
  });
  const seen = new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    look();
  });
  // Another language turns the page around. The shapes are read from the other side then, so they grow again.
  const turned = new MutationObserver(() => {
    const now = document.documentElement.dir === "rtl";
    if (now !== rtl && !still) grown = 0;
    rtl = now;
    stir();
  });
  const lost = (e: Event) => {
    e.preventDefault();
    onLost();
  };

  function show(next: Chapter[]) {
    for (const { element } of chapters) resized.unobserve(element);
    chapters = next;
    for (const { element } of chapters) resized.observe(element); // its first call measures and draws
  }

  last = stirred = performance.now();
  show(chapters);
  resized.observe(canvas);
  seen.observe(canvas);
  turned.observe(document.documentElement, { attributes: true, attributeFilter: ["dir"] });
  addEventListener("scroll", scrolled, { passive: true });
  document.addEventListener("visibilitychange", look);
  canvas.addEventListener("webglcontextlost", lost);

  return {
    show,
    busy(on) {
      waiting = on;
      if (still || !on) return;
      if (wave < 0) wave = 0;
      stir();
    },
    dispose() {
      stopped = true;
      cancelAnimationFrame(request);
      resized.disconnect();
      seen.disconnect();
      turned.disconnect();
      removeEventListener("scroll", scrolled);
      document.removeEventListener("visibilitychange", look);
      canvas.removeEventListener("webglcontextlost", lost);
      field.dispose();
      mark.dispose();
      renderer.dispose();
    },
  };
}
