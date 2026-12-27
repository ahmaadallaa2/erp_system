import {
  Color, DirectionalLight, HemisphereLight, InstancedBufferAttribute, InstancedMesh, MeshDepthMaterial, MeshStandardMaterial, Object3D, PCFShadowMap,
  OrthographicCamera, PlaneGeometry, Mesh, Ray, Raycaster, RGBADepthPacking, Scene, ShadowMaterial, Vector2, Vector3, WebGLRenderer, Box3, type Material,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { gsap } from "gsap";

/*
 * The period day by day: every day is a column on a floor of rows (calendar.ts), and time runs in the direction of the
 * text. This file knows three and nothing of React; it is loaded with the first dashboard that shows it (ADR-0013).
 */

export interface FieldDay {
  /** Its place on the floor, from the side the text begins at and from the back. */
  col: number;
  row: number;
  value: number;
}

export interface FieldPoint {
  x: number;
  y: number;
}

export interface FieldOptions {
  days: FieldDay[];
  rtl: boolean;
  /** No movement: every change is there at once. */
  still: boolean;
  /** The day under the pointer, or null. */
  onHover: (day: number | null) => void;
  /** The day was pressed, not dragged. */
  onPick: (day: number) => void;
  /** After every drawing: where things of the page stand. */
  onDraw: (place: { front: (col: number) => FieldPoint; side: (row: number) => FieldPoint; top: (day: number) => FieldPoint }) => void;
  onReady: () => void;
  onLost: () => void;
}

export interface FieldHandle {
  setDays: (days: FieldDay[]) => void;
  setRtl: (rtl: boolean) => void;
  /** Seen from above, as a calendar whose colours are the values. */
  setFlat: (flat: boolean) => void;
  /** Marks a day from outside: the arrow keys, or the note of the best day. */
  setActive: (day: number | null) => void;
  dispose: () => void;
}

const TILE = 0.2;
const RAD = Math.PI / 180;
const STANDING = { pitch: 33 * RAD, yaw: 9 * RAD };
const ABOVE = { pitch: 89.9 * RAD, yaw: 0 };

/** Lifts the upper half of a box to the height of its day, so that its rounded edges keep their shape. */
function lift(material: Material, colours?: { low: Color; high: Color; peak: Color; now: Color; rim: Color }) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aHeight;\nattribute vec3 aLook;\nvarying float vAt;\nvarying float vTall;\nvarying vec3 vLook;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nif (position.y > 0.5) transformed.y = position.y - 1.0 + aHeight;\nvAt = transformed.y;\nvTall = aHeight;\nvLook = aLook;");
    if (!colours) return;
    Object.assign(shader.uniforms, { uLow: { value: colours.low }, uHigh: { value: colours.high }, uPeak: { value: colours.peak }, uNow: { value: colours.now }, uRim: { value: colours.rim } });
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vAt;\nvarying float vTall;\nvarying vec3 vLook;\nuniform vec3 uLow;\nuniform vec3 uHigh;\nuniform vec3 uPeak;\nuniform vec3 uNow;\nuniform vec3 uRim;")
      /* vLook: x the value against the best day, y the newest day, z how far the day is marked */
      .replace("#include <color_fragment>", `#include <color_fragment>
        float amount = vLook.x;
        vec3 body = amount < 0.5 ? mix(uLow, uHigh, amount * 2.0) : mix(uHigh, uPeak, amount * 2.0 - 1.0);
        body = mix(body, uNow, vLook.y);
        float up = clamp(vAt / max(vTall, 0.6), 0.0, 1.0);
        body *= mix(0.34, 1.0, smoothstep(0.0, 1.0, up));
        diffuseColor.rgb = mix(body, uRim, vLook.z * 0.75);`)
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * (0.16 + 0.5 * vLook.z + 0.25 * vLook.y);");
  };
}

export function mountField(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext, options: FieldOptions): FieldHandle {
  const { still, onHover, onPick, onDraw } = options;
  let { days, rtl } = options;
  const root = getComputedStyle(document.documentElement);
  const token = (name: string) => new Color(root.getPropertyValue(name).trim());

  const renderer = new WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true });
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const scene = new Scene();
  // Without perspective: two columns of one height look alike wherever they stand.
  const camera = new OrthographicCamera(-1, 1, 1, -1, 1, 1000);
  let aspect = 2.5;
  scene.add(new HemisphereLight(0xdcebff, 0x0b1829, 1.5));
  const sun = new DirectionalLight(0xffffff, 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 1024);
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.05;
  scene.add(sun, sun.target);

  const floor = new Mesh(new PlaneGeometry(400, 200), new ShadowMaterial({ opacity: 0.42 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const box = new RoundedBoxGeometry(0.8, 1, 0.8, 2, 0.07).translate(0, 0.5, 0);
  const material = new MeshStandardMaterial({ roughness: 0.42, metalness: 0.05 });
  lift(material, { low: token("--color-field-low"), high: token("--color-field-high"), peak: token("--color-field-peak"), now: token("--color-mark-gold"), rim: token("--color-white") });
  const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
  lift(depth);

  let mesh: InstancedMesh | null = null;
  let heights = new InstancedBufferAttribute(new Float32Array(0), 1);
  let looks = new InstancedBufferAttribute(new Float32Array(0), 3);
  let cols = 1;
  let rows = 1;
  /** Room between two rows: enough to see over a row to the one behind it. */
  let gap = 1;
  let top = 1;
  let tall = 1;
  let marked: number | null = null;
  let hovered: number | null = null;
  let asked = 0;
  let stopped = false;
  let ready = false;

  /** What moves. GSAP changes these numbers and asks for a drawing. */
  const at = { rise: still ? 1 : 0, flat: 0, pitch: STANDING.pitch, yaw: STANDING.yaw, turn: 0, tilt: 0, leanX: 0, leanY: 0, fit: 1 };
  const glow: number[] = [];

  const side = () => (rtl ? -1 : 1);
  const placeX = (col: number) => (col - (cols - 1) / 2) * side();
  const placeZ = (row: number) => (row - (rows - 1) / 2) * gap;
  /** The days rise one after the other, from the oldest. */
  const risen = (col: number) => {
    const part = Math.min(1, Math.max(0, at.rise * 1.75 - 0.75 * (col / Math.max(1, cols - 1))));
    const back = part - 1;
    return part <= 0 ? 0 : 1 + 2.1 * back * back * back + 1.1 * back * back; // a little past its height, then back
  };
  const heightOf = (i: number) => {
    const d = days[i];
    const standing = TILE + (tall * d.value) / top;
    return Math.max(0.12, (TILE + (standing - TILE) * risen(d.col)) * (1 - at.flat) + TILE * at.flat);
  };

  function build() {
    if (mesh) {
      scene.remove(mesh);
      mesh.dispose();
    }
    cols = Math.max(...days.map((d) => d.col), 0) + 1;
    rows = Math.max(...days.map((d) => d.row), 0) + 1;
    gap = rows > 4 ? 1.55 : 3;
    top = Math.max(...days.map((d) => d.value), 1);
    size();
    const geometry = box.clone();
    heights = new InstancedBufferAttribute(new Float32Array(days.length), 1);
    looks = new InstancedBufferAttribute(new Float32Array(days.length * 3), 3);
    geometry.setAttribute("aHeight", heights);
    geometry.setAttribute("aLook", looks);
    mesh = new InstancedMesh(geometry, material, days.length);
    mesh.customDepthMaterial = depth;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    const one = new Object3D();
    days.forEach((d, i) => {
      one.position.set(placeX(d.col), 0, placeZ(d.row));
      one.updateMatrix();
      mesh!.setMatrixAt(i, one.matrix);
    });
    glow.length = 0;
    glow.push(...days.map(() => 0));
    scene.add(mesh);
    // The light comes from the front and the side the text begins at, wide enough for the whole field.
    const half = cols / 2 + 6;
    sun.position.set(side() * half * 0.55, 34, 24);
    Object.assign(sun.shadow.camera, { left: -half, right: half, top: 22, bottom: -22, near: 1, far: 110 });
    sun.shadow.camera.updateProjectionMatrix();
  }

  /** The best day is as tall as the shape of the canvas allows. */
  function size() {
    const { pitch, yaw } = STANDING;
    const ground = (rows * gap * Math.cos(yaw) + cols * Math.sin(yaw)) * Math.sin(pitch);
    tall = Math.min(cols * 0.5, Math.max(3.5, ((cols + 1) / aspect - ground) / Math.cos(pitch)));
  }

  const corner = new Vector3();
  const right = new Vector3();
  const up = new Vector3();
  const back = new Vector3();
  const middle = new Vector3();

  /** Stands the camera so that the whole field fills the canvas, whatever the angle. */
  function aim() {
    const pitch = Math.min(ABOVE.pitch, Math.max(8 * RAD, at.pitch + (at.tilt + at.leanY) * (1 - at.flat)));
    const yaw = (at.yaw + (at.turn + at.leanX) * (1 - at.flat)) * side();
    back.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    right.set(Math.cos(yaw), 0, -Math.sin(yaw));
    up.crossVectors(back, right);
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
    const h = tall * (1 - at.flat);
    for (let c = 0; c < 8; c++) {
      corner.set((c & 1 ? 0.5 : -0.5) * cols, c & 2 ? h : 0, (c & 4 ? 0.5 : -0.5) * rows * gap);
      const [x, y] = [corner.dot(right), corner.dot(up)];
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    middle.copy(right).multiplyScalar((x0 + x1) / 2).addScaledVector(up, (y0 + y1) / 2);
    const half = (Math.max(x1 - x0, (y1 - y0) * aspect) / 2) * at.fit;
    Object.assign(camera, { left: -half, right: half, top: half / aspect, bottom: -half / aspect });
    camera.position.copy(middle).addScaledVector(back, 300);
    camera.up.copy(up);
    camera.lookAt(middle);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  const point = (v: Vector3): FieldPoint => {
    v.project(camera);
    return { x: ((v.x + 1) / 2) * canvas.clientWidth, y: ((1 - v.y) / 2) * canvas.clientHeight };
  };

  function draw() {
    asked = 0;
    if (stopped || !mesh || !canvas.clientWidth) return;
    const newest = days.length - 1;
    days.forEach((d, i) => {
      heights.setX(i, heightOf(i));
      looks.setXYZ(i, d.value / top, i === newest ? 1 : 0, glow[i]);
    });
    heights.needsUpdate = looks.needsUpdate = true;
    aim();
    renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, camera);
    onDraw({
      front: (col) => point(new Vector3(placeX(col), 0, (rows * gap) / 2)),
      side: (row) => point(new Vector3(placeX(-1), 0, placeZ(row))),
      top: (i) => point(new Vector3(placeX(days[i].col), heightOf(i), placeZ(days[i].row))),
    });
    if (!ready) {
      ready = true;
      options.onReady();
    }
  }
  const ask = () => {
    if (!stopped) asked ||= requestAnimationFrame(draw);
  };
  /** Moves the numbers of `at`, or sets them where nothing should move. */
  const go = (to: gsap.TweenVars, seconds: number, ease = "power3.inOut") => gsap.to(at, { ...to, duration: still ? 0 : seconds, ease, overwrite: "auto", onUpdate: ask });

  function mark(day: number | null) {
    if (day === marked) return;
    for (const [i, value] of [[marked, 0], [day, 1]] as const)
      if (i !== null && i < glow.length) gsap.to(glow, { [i]: value, duration: still ? 0 : 0.25, ease: "power2.out", onUpdate: ask });
    marked = day;
  }

  /* ---------- The pointer ---------- */

  const caster = new Raycaster();
  const ray = new Ray();
  const pointer = new Vector2();
  const bounds = new Box3();
  const hit = new Vector3();
  function dayAt(e: PointerEvent): number | null {
    const r = canvas.getBoundingClientRect();
    pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
    caster.setFromCamera(pointer, camera);
    ray.copy(caster.ray);
    let nearest = Infinity;
    let found: number | null = null;
    days.forEach((d, i) => {
      const [x, z] = [placeX(d.col), placeZ(d.row)];
      bounds.min.set(x - 0.5, 0, z - 0.5);
      bounds.max.set(x + 0.5, heightOf(i), z + 0.5);
      if (!ray.intersectBox(bounds, hit)) return;
      const far = hit.distanceToSquared(ray.origin);
      if (far < nearest) [nearest, found] = [far, i];
    });
    return found;
  }

  let drag: { x: number; y: number; turn: number; tilt: number; moved: boolean } | null = null;
  const lean = still ? null : { x: gsap.quickTo(at, "leanX", { duration: 0.9, ease: "power2.out", onUpdate: ask }), y: gsap.quickTo(at, "leanY", { duration: 0.9, ease: "power2.out" }) };
  const hover = (day: number | null) => {
    if (day === hovered) return;
    hovered = day;
    mark(day);
    onHover(day);
  };
  const move = (e: PointerEvent) => {
    if (drag) {
      const [dx, dy] = [e.clientX - drag.x, e.clientY - drag.y];
      if (Math.hypot(dx, dy) > 5) drag.moved = true;
      if (!drag.moved) return;
      hover(null);
      at.turn = Math.max(-46 * RAD, Math.min(34 * RAD, drag.turn - dx * side() * 0.0035));
      if (e.pointerType === "mouse") at.tilt = Math.max(-16 * RAD, Math.min(50 * RAD, drag.tilt + dy * 0.004));
      ask();
      return;
    }
    if (e.pointerType === "mouse") {
      const r = canvas.getBoundingClientRect();
      lean?.x(((e.clientX - r.left) / r.width - 0.5) * -7 * RAD * side());
      lean?.y(((e.clientY - r.top) / r.height - 0.5) * 5 * RAD);
    }
    hover(dayAt(e));
  };
  const down = (e: PointerEvent) => {
    if (e.button) return;
    drag = { x: e.clientX, y: e.clientY, turn: at.turn, tilt: at.tilt, moved: false };
    if (at.flat < 0.5) canvas.setPointerCapture(e.pointerId);
  };
  const release = (e: PointerEvent) => {
    const was = drag;
    drag = null;
    if (!was) return;
    if (was.moved) go({ turn: 0, tilt: 0 }, 1.4, "elastic.out(1, 0.75)");
    else if (e.type === "pointerup") {
      const day = dayAt(e);
      hover(day);
      if (day !== null && e.pointerType === "mouse") onPick(day);
    }
  };
  const leave = (e: PointerEvent) => {
    if (drag) return;
    if (e.pointerType === "mouse") hover(null);
    lean?.x(0);
    lean?.y(0);
  };

  /* ---------- The page around it ---------- */

  const resized = new ResizeObserver(() => {
    const [w, h] = [canvas.clientWidth, canvas.clientHeight];
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(w, h, false);
    aspect = w / h;
    size();
    draw(); // setSize clears the canvas
  });
  const lost = (e: Event) => {
    e.preventDefault();
    options.onLost();
  };

  build();
  resized.observe(canvas);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);
  canvas.addEventListener("pointerleave", leave);
  canvas.addEventListener("webglcontextlost", lost);
  if (!still) {
    // It opens as a calendar seen from above, leans down, and the year grows out of it.
    Object.assign(at, { pitch: 70 * RAD, yaw: 0, fit: 1.12 });
    go({ pitch: STANDING.pitch, yaw: STANDING.yaw, fit: 1 }, 1.9);
    gsap.to(at, { rise: 1, duration: 1.9, delay: 0.25, ease: "power2.out", onUpdate: ask });
  }

  return {
    setDays(next) {
      days = next;
      marked = hovered = null;
      onHover(null);
      at.rise = still ? 1 : 0;
      build();
      gsap.to(at, { rise: 1, duration: still ? 0 : 1.3, ease: "power2.out", overwrite: "auto", onUpdate: ask });
      ask();
    },
    setRtl(next) {
      if (next === rtl) return;
      rtl = next;
      build();
      ask();
    },
    setFlat(flat) {
      go({ flat: flat ? 1 : 0, pitch: flat ? ABOVE.pitch : STANDING.pitch, yaw: flat ? ABOVE.yaw : STANDING.yaw, turn: 0, tilt: 0 }, 1.1);
    },
    setActive: mark,
    dispose() {
      stopped = true;
      cancelAnimationFrame(asked);
      gsap.killTweensOf(at);
      gsap.killTweensOf(glow);
      resized.disconnect();
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointerup", release);
      canvas.removeEventListener("pointercancel", release);
      canvas.removeEventListener("pointerleave", leave);
      canvas.removeEventListener("webglcontextlost", lost);
      mesh?.geometry.dispose();
      mesh?.dispose();
      box.dispose();
      material.dispose();
      depth.dispose();
      floor.geometry.dispose();
      floor.material.dispose();
      renderer.dispose();
    },
  };
}
