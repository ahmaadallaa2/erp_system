import { PerspectiveCamera, Scene, Vector2, Vector3, WebGLRenderer } from "three";
import { readColors } from "./colors";
import { createField } from "./field";
import { createMark } from "./mark";
import { FINISHED, LOCK, progress, STROKES_START, WAVE_SPEED } from "./timeline";

const MAX_PIXEL_RATIO = 1.5;

/** The camera looks down on the field at this angle: steep enough to read the word, flat enough to see it stand. */
const PITCH = (50 * Math.PI) / 180;
/** The word and the mark together, in columns: the picture that has to fit into the place the page gives it. */
const PICTURE = { width: 50, height: 41 };
const PICTURE_FOV = (26 * Math.PI) / 180;
const MARK_SIZE = 16;
/** The middle of the mark, in columns above the middle of the word on the screen. */
const MARK_ABOVE = 20.5;
/** The middle of the picture, measured the same way. */
const PICTURE_MIDDLE = 9.6;

export interface SceneOptions {
  /** An empty element of the page: the picture is centred on it and fits into it, in either direction of the text. */
  place: HTMLElement;
  /** One frame of the finished pose and no loop, for prefers-reduced-motion. */
  still: boolean;
  /** The first frame is on the canvas. */
  onReady: () => void;
  /** The browser took the WebGL context away. */
  onLost: () => void;
}

/**
 * Draws the bond on a canvas that already has a WebGL2 context (openContext) and returns what stops it.
 * It draws only while the tab is visible and the canvas is on the screen. The caller releases the context.
 */
export function mountScene(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext, options: SceneOptions): () => void {
  const { place, still, onReady, onLost } = options;
  const colors = readColors();
  const renderer = new WebGLRenderer({ canvas, context: gl });
  renderer.setClearColor(colors.ink);

  const camera = new PerspectiveCamera(30, 1, 10, 400);
  const up = new Vector3(0, Math.cos(PITCH), -Math.sin(PITCH));
  const back = new Vector3(0, Math.sin(PITCH), Math.cos(PITCH));
  camera.position.copy(up).multiplyScalar(PICTURE_MIDDLE).addScaledVector(back, PICTURE.height / 2 / Math.tan(PICTURE_FOV / 2));
  camera.rotation.x = -PITCH;

  // The mark stands above the field, behind the word, and faces the camera.
  const markAt = up.clone().multiplyScalar(MARK_ABOVE);
  const mark = createMark(colors, MARK_SIZE);
  mark.group.position.copy(markAt);
  mark.group.quaternion.copy(camera.quaternion);
  const field = createField(colors, new Vector2(markAt.x, markAt.z), WAVE_SPEED, markAt);

  const scene = new Scene();
  scene.add(field.mesh, mark.group);

  let clock = still ? FINISHED : 0;
  let last = 0;
  let request = 0;
  let onScreen = true;
  let ready = false;
  let stopped = false;
  const middle = new Vector2();
  let fit = 0;

  /** Aims the camera so that the picture sits in `place`. The perspective is the same at every size. */
  function aim(ease: number) {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const c = canvas.getBoundingClientRect();
    const p = place.getBoundingClientRect();
    const x = p.left + p.width / 2 - c.left - width / 2;
    const y = p.top + p.height / 2 - c.top - height / 2;
    const size = Math.min(p.height, (p.width * PICTURE.height) / PICTURE.width) || height;
    middle.set(middle.x + (x - middle.x) * ease, middle.y + (y - middle.y) * ease);
    fit += (size - fit) * ease;
    camera.aspect = width / height;
    camera.fov = (2 * Math.atan((Math.tan(PICTURE_FOV / 2) * height) / fit) * 180) / Math.PI;
    camera.setViewOffset(width, height, -middle.x, -middle.y, width, height);
  }

  function draw(ease: number) {
    aim(ready ? ease : 1);
    mark.update(clock);
    const lit = still ? 0 : Math.exp(-Math.max(0, clock - LOCK) * 2.2) * (clock > LOCK ? 1 : 0);
    field.update(clock, clock - LOCK, 0.35 * progress(clock, 0, STROKES_START) + 0.65 * progress(clock, LOCK - 0.1, LOCK + 0.1) + 1.4 * lit);
    renderer.render(scene, camera);
    if (!ready) {
      ready = true;
      onReady();
    }
  }

  function frame(now: number) {
    request = 0;
    // A long pause (a slow frame, another tab) does not skip a part of the scene.
    const passed = Math.min((now - last) / 1000, 0.1);
    last = now;
    clock += passed;
    draw(1 - Math.exp(-passed * 9));
    wake();
  }

  function wake() {
    if (still || stopped || request || !onScreen || document.hidden) return;
    request = requestAnimationFrame(frame);
  }

  /** The tab or the canvas came into view or left it. */
  function look() {
    last = performance.now();
    if (!document.hidden && onScreen) return wake();
    cancelAnimationFrame(request);
    request = 0;
  }

  const resized = new ResizeObserver(() => {
    renderer.setPixelRatio(Math.min(devicePixelRatio, MAX_PIXEL_RATIO));
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    draw(1); // setSize clears the canvas: draw in the same frame, so it does not blink
  });
  const seen = new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    look();
  });
  // Another language turns the page around; the still frame has no loop that would follow.
  const turned = new MutationObserver(() => still && requestAnimationFrame(() => !stopped && draw(1)));
  const lost = (e: Event) => {
    e.preventDefault();
    onLost();
  };

  last = performance.now();
  resized.observe(canvas);
  seen.observe(canvas);
  turned.observe(document.documentElement, { attributes: true, attributeFilter: ["dir"] });
  document.addEventListener("visibilitychange", look);
  canvas.addEventListener("webglcontextlost", lost);

  return () => {
    stopped = true;
    cancelAnimationFrame(request);
    resized.disconnect();
    seen.disconnect();
    turned.disconnect();
    document.removeEventListener("visibilitychange", look);
    canvas.removeEventListener("webglcontextlost", lost);
    field.dispose();
    mark.dispose();
    renderer.dispose();
  };
}
