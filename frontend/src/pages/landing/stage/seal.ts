import { CanvasTexture, ExtrudeGeometry, Group, LinearFilter, Mesh, PlaneGeometry, ShaderMaterial, Shape, Vector2, Vector3 } from "three";
import { GOLD, HOT, INK, LIGHT } from "./colors";
import { STRANDS } from "./thread";

/** The mark of Wethaq (frontend/shared/assets/wethaq-mark.svg), in its box of 56. */
const MARK = [
  "M0.246826 4.54272H10.5626V35.6411L16.2105 41.289L31.021 26.4785L38.3158 33.7732L16.2105 55.8785L0.246826 39.9111V4.54272Z",
  "M45.4373 4.54272H55.7531V39.9111L39.7894 55.8785L32.4946 48.5838L45.4373 35.6411V4.54272Z",
];
const DIAMOND = "M28.0001 0.121582L37.579 9.70053L28.0001 19.2795L18.4211 9.70053L28.0001 0.121582Z";

const HALF = 1.3;        // the texture covers -HALF..HALF
const MARK_SIZE = 1.02;  // width of the mark in the seal
/** The diamond of the mark. The cracks start here, and so does the thread. */
export const HEART = new Vector3(0, ((28 - 9.7) / 56) * MARK_SIZE, 0);

/** A small steady random, so the seal breaks the same way every time. */
const noise = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

/** The rim of a pressed seal is never a true circle. */
const rim = (a: number) => 1.04 + 0.022 * Math.sin(a * 3 + 0.6) + 0.016 * Math.sin(a * 7 + 2.1) + 0.008 * Math.sin(a * 13);

const CRACK_ANGLES = [0.32, 1.38, 2.55, 3.62, 4.5, 5.42];
export const crackAngles = (): number[] => CRACK_ANGLES.slice(0, STRANDS);

/** One crack, from the diamond to outside of the rim. */
function crack(k: number): Vector2[] {
  const angle = CRACK_ANGLES[k], points = [new Vector2(HEART.x, HEART.y)];
  const steps = 9;
  for (let i = 1; i <= steps; i++) {
    const r = (i / steps) * 1.9;
    const side = (noise(k * 13 + i) - 0.5) * 0.17 * (i < 2 ? 0.4 : 1);
    points.push(new Vector2(HEART.x + Math.cos(angle) * r - Math.sin(angle) * side, HEART.y + Math.sin(angle) * r + Math.cos(angle) * side));
  }
  // Stop at the rim.
  const out: Vector2[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const p = points[i], edge = rim(Math.atan2(p.y, p.x));
    if (p.length() < edge) { out.push(p); continue; }
    let lo = 0, hi = 1;
    const q = out[out.length - 1], m = new Vector2();
    for (let s = 0; s < 20; s++) { const mid = (lo + hi) / 2; m.lerpVectors(q, p, mid); if (m.length() < rim(Math.atan2(m.y, m.x))) lo = mid; else hi = mid; }
    out.push(m.clone());
    break;
  }
  return out;
}

const CRACKS = Array.from({ length: STRANDS }, (_, k) => crack(k));

/** The pieces between the cracks. Each second one is broken once more across. */
function pieces(): Vector2[][] {
  const out: Vector2[][] = [];
  for (let k = 0; k < STRANDS; k++) {
    const a = CRACKS[k], b = CRACKS[(k + 1) % STRANDS];
    const from = Math.atan2(a[a.length - 1].y, a[a.length - 1].x);
    let to = Math.atan2(b[b.length - 1].y, b[b.length - 1].x);
    while (to < from) to += Math.PI * 2;
    const arc: Vector2[] = [];
    for (let i = 1; i < 18; i++) { const w = from + ((to - from) * i) / 18; arc.push(new Vector2(Math.cos(w) * rim(w), Math.sin(w) * rim(w))); }
    const cut = Math.min(3, a.length - 2, b.length - 2);
    if (cut >= 2) {
      const mid = a[cut].clone().add(b[cut]).multiplyScalar(0.5);
      mid.x += (noise(k + 40) - 0.5) * 0.12; mid.y += (noise(k + 50) - 0.5) * 0.12;
      out.push([...a.slice(0, cut + 1), mid, ...b.slice(1, cut + 1).reverse()]);
      out.push([...a.slice(cut), ...arc, ...b.slice(cut).reverse(), mid]);
    } else out.push([...a, ...arc, ...b.slice(1).reverse()]);
  }
  return out;
}

/** Height of the relief in red, the cracks in green, their glow in blue. */
function relief(size: number): CanvasTexture {
  const layer = (draw: (g: CanvasRenderingContext2D) => void, blur: number) => {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const g = c.getContext("2d")!;
    g.fillStyle = "#000"; g.fillRect(0, 0, size, size);
    if (blur) g.filter = `blur(${blur}px)`;
    g.translate(size / 2, size / 2);
    g.scale(size / (2 * HALF), -size / (2 * HALF));
    draw(g);
    return g.getImageData(0, 0, size, size).data;
  };
  const unit = size / 1024;
  const ring = (g: CanvasRenderingContext2D, r: number, w: number, shade: number, loose = 0) => {
    g.beginPath();
    for (let i = 0; i <= 200; i++) { const a = (i / 200) * Math.PI * 2, q = r + (rim(a) - 1.04) * loose; g.lineTo(Math.cos(a) * q, Math.sin(a) * q); }
    g.lineWidth = w; g.strokeStyle = `rgb(${shade},${shade},${shade})`; g.stroke();
  };
  const mark = (g: CanvasRenderingContext2D, paths: string[], shade: number) => {
    g.save();
    g.scale(MARK_SIZE / 56, -MARK_SIZE / 56); g.translate(-28, -28);
    g.fillStyle = `rgb(${shade},${shade},${shade})`;
    for (const d of paths) g.fill(new Path2D(d));
    g.restore();
  };
  const height = layer((g) => {
    ring(g, 0.955, 0.1, 165, 1);          // the lip that the press pushes up
    ring(g, 0.79, 0.014, 120); ring(g, 0.755, 0.014, 120);
    // Fine lines as on a printed bond, between the lip and the field.
    g.strokeStyle = "rgb(88,88,88)"; g.lineWidth = 0.008;
    for (let i = 0; i < 90; i++) { const a = (i / 90) * Math.PI * 2; g.beginPath(); g.moveTo(Math.cos(a) * 0.81, Math.sin(a) * 0.81); g.lineTo(Math.cos(a + 0.09) * 0.885, Math.sin(a + 0.09) * 0.885); g.stroke(); }
    mark(g, [...MARK, DIAMOND], 190);
  }, 3.2 * unit);
  const lines = (w: number) => (g: CanvasRenderingContext2D) => {
    g.strokeStyle = "#fff"; g.lineJoin = "round"; g.lineCap = "round";
    for (const c of CRACKS) for (let i = 1; i < c.length; i++) {
      g.beginPath(); g.moveTo(c[i - 1].x, c[i - 1].y); g.lineTo(c[i].x, c[i].y);
      g.lineWidth = w * (1 - (i / c.length) * 0.65); g.stroke();
    }
  };
  const thin = layer(lines(0.026), 0.8 * unit), wide = layer(lines(0.07), 15 * unit);
  const gold = layer((g) => mark(g, [DIAMOND], 255), 1 * unit);
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!, img = g.createImageData(size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    img.data[i] = height[i]; img.data[i + 1] = thin[i]; img.data[i + 2] = Math.min(255, wide[i] * 1.5);
    img.data[i + 3] = 128 + gold[i] / 2.008; // never 0: a canvas drops the colour of a clear pixel
  }
  g.putImageData(img, 0, 0);
  const t = new CanvasTexture(c);
  t.premultiplyAlpha = false;
  t.minFilter = t.magFilter = LinearFilter;
  t.generateMipmaps = false;
  return t;
}

const vertex = /* glsl */ `
varying vec3 vRest, vView, vN;
varying float vFace;
void main() {
  vRest = position; vFace = normal.z;
  vN = normalize(normalMatrix * normal);
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  vView = view.xyz;
  gl_Position = projectionMatrix * view;
}`;

const fragment = /* glsl */ `
precision highp float;
uniform sampler2D uRelief;
uniform float uPass, uCrack, uHeat, uShow, uTexel, uCool, uGleam, uWarm;
uniform vec3 uInk, uGold, uLight, uHot, uHeart;
varying vec3 vRest, vView, vN;
varying float vFace;
void main() {
  vec2 uv = vRest.xy / ${(2 * HALF).toFixed(2)} + 0.5;
  vec4 m = texture2D(uRelief, uv);
  float gold = clamp((m.a - 0.5) * 2.0, 0.0, 1.0);
  float front = step(0.5, vFace);
  float hx = texture2D(uRelief, uv + vec2(uTexel, 0.0)).r - texture2D(uRelief, uv - vec2(uTexel, 0.0)).r;
  float hy = texture2D(uRelief, uv + vec2(0.0, uTexel)).r - texture2D(uRelief, uv - vec2(0.0, uTexel)).r;
  vec3 n = normalize(vN + vec3(-hx, -hy, 0.0) * 2.6 * front);
  vec3 v = normalize(-vView);
  vec3 key = normalize(vec3(-0.5, 0.7, 0.75)), rim = normalize(vec3(0.85, -0.4, 0.35));
  float lit = max(dot(n, key), 0.0);
  float shine = pow(max(dot(n, normalize(key + v)), 0.0), 40.0);
  float back = pow(max(dot(n, normalize(rim + v)), 0.0), 14.0);
  // Lacquer: dark in the body, with a broad sheen that falls from the upper left.
  float sheen = smoothstep(1.5, -0.6, dot(vRest.xy, vec2(0.62, -0.78)) + 0.35);
  vec3 col = uInk * (0.8 + 1.2 * lit) + vec3(0.10, 0.155, 0.235) * sheen * sheen * lit * 0.95;
  col += vec3(0.78, 0.80, 0.84) * shine * 0.42 + uLight * back * 0.6;
  col += vec3(0.12, 0.17, 0.25) * pow(1.0 - max(dot(n, v), 0.0), 2.0);
  col *= mix(0.45, 1.0, front);
  col = mix(col, uGold * (0.35 + 0.8 * lit) + uHot * shine * 0.6, gold * front);

  // A light crosses the seal from the right. The mark takes it and keeps it, so it can be read before the seal breaks.
  float mark = smoothstep(0.66, 0.73, m.r) * front * (1.0 - gold);
  float sweep = dot(vRest.xy, normalize(vec2(-1.0, -0.45))) - mix(-1.5, 1.7, uGleam);
  float on = step(0.001, uGleam);
  float band = exp(-sweep * sweep * 22.0) * on * front;
  float kept = smoothstep(0.12, -0.25, sweep) * on;
  col = mix(col, vec3(0.93, 0.91, 0.86) * (0.74 + 0.5 * lit), mark * kept * 0.86);
  col += uLight * band * (0.16 + 0.75 * mark + 0.9 * shine + 0.5 * back);

  col += uLight * uWarm * (0.10 * mark + 0.35 * gold + 0.5 * back) * front;

  float far = distance(vRest.xy, uHeart.xy);
  float open = 1.0 - smoothstep(uCrack - 0.16, uCrack, far);
  float line = (m.g + m.b * 0.55) * open * front * uCool;
  vec3 glow = mix(uLight, uHot, m.g) * line * uHeat;
  glow += uLight * gold * front * uHeat * smoothstep(0.0, 0.3, uCrack) * 0.9 * uCool;
  glow += uGold * step(abs(vFace), 0.5) * uHeat * uCool * smoothstep(0.2, 1.0, uCrack); // the broken sides are still hot
  if (uPass > 0.5) { gl_FragColor = vec4((glow + uLight * band * (0.05 + 0.5 * mark + 0.6 * gold) + uLight * uWarm * (0.16 * mark + 0.9 * gold)) * uShow, 1.0); return; }
  gl_FragColor = vec4((col + glow) * uShow, uShow);
}`;

/** The seal. It breaks into the thread at the start; its pieces keep their place in it, so it can be put together again. */
export class Seal {
  readonly group = new Group();
  readonly uniforms;
  private parts: { mesh: Mesh; home: Vector3; away: Vector3; spin: Vector3; late: number }[] = [];
  readonly shock: Mesh;
  /** What shines through the cracks. */
  private inside: Mesh;
  private insideUniforms;
  readonly shockUniforms;

  constructor(uPass: { value: number }, detail: number) {
    this.uniforms = {
      uRelief: { value: relief(detail) }, uTexel: { value: 1.6 / detail }, uPass, uCrack: { value: 0 }, uHeat: { value: 0 }, uCool: { value: 1 }, uGleam: { value: 0 }, uWarm: { value: 0 }, uShow: { value: 0 },
      uInk: { value: INK }, uGold: { value: GOLD }, uLight: { value: LIGHT }, uHot: { value: HOT }, uHeart: { value: HEART },
    };
    const material = new ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, uniforms: this.uniforms, transparent: true, premultipliedAlpha: true });
    pieces().forEach((points, i) => {
      const geometry = new ExtrudeGeometry(new Shape(points), { depth: 0.13, bevelEnabled: false, curveSegments: 1 });
      geometry.translate(0, 0, -0.13);
      const middle = points.reduce((sum, p) => sum.add(p), new Vector2()).divideScalar(points.length);
      const out = middle.clone().sub(new Vector2(HEART.x, HEART.y)).normalize();
      const mesh = new Mesh(geometry, material);
      // Turn around the middle of the piece, while the shader still knows its place in the seal.
      const pivot = new Group();
      pivot.position.set(middle.x, middle.y, 0);
      mesh.position.set(-middle.x, -middle.y, 0);
      mesh.renderOrder = 40;
      pivot.add(mesh);
      this.group.add(pivot);
      this.parts.push({
        mesh, home: pivot.position.clone(),
        away: new Vector3(out.x * (0.9 + noise(i) * 1.1), out.y * (0.8 + noise(i + 9) * 1) - 0.35, -3 - noise(i + 3) * 6),
        spin: new Vector3((noise(i + 5) - 0.5) * 5, (noise(i + 6) - 0.5) * 5, (noise(i + 7) - 0.5) * 3),
        late: noise(i + 21) * 0.25,
      });
    });
    this.insideUniforms = { uPass, uLight: { value: LIGHT }, uHot: { value: HOT }, uShow: { value: 0 }, uHeart: { value: HEART } };
    this.inside = new Mesh(new PlaneGeometry(2.4, 2.4), new ShaderMaterial({
      vertexShader: "varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `precision highp float; uniform vec3 uLight, uHot, uHeart; uniform float uShow, uPass; varying vec2 vP;
        void main() { float a = smoothstep(1.02, 0.55, length(vP)) * uShow; float r = distance(vP, uHeart.xy);
          gl_FragColor = vec4(mix(uHot, uLight, smoothstep(0.0, 1.1, r)) * a * mix(1.0, 0.55, uPass), 0.0); }`,
      uniforms: this.insideUniforms, transparent: true, premultipliedAlpha: true, depthWrite: false,
    }));
    this.inside.position.z = -0.12;
    this.inside.renderOrder = 38;
    this.group.add(this.inside);
    this.shockUniforms = { uPass, uGrow: { value: 0 }, uLight: { value: LIGHT } };
    this.shock = new Mesh(new PlaneGeometry(9, 9), new ShaderMaterial({
      vertexShader: "varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `precision highp float; uniform float uGrow, uPass; uniform vec3 uLight; varying vec2 vP;
        void main() { float r = length(vP), at = 1.0 + uGrow * 3.2;
          float a = exp(-pow((r - at) * mix(22.0, 7.0, uGrow), 2.0)) * (1.0 - uGrow) * step(0.001, uGrow) * smoothstep(0.96, 1.1, r);
          gl_FragColor = vec4(vec3(1.0, 0.68, 0.3) * a * 0.5, 0.0); }`,
      uniforms: this.shockUniforms, transparent: true, premultipliedAlpha: true, depthWrite: false,
    }));
    this.shock.position.z = -0.2;
    this.shock.renderOrder = 39;
  }

  /** 0: whole. A little above 0: the cracks stand open. 1: every piece is gone. */
  break(k: number): void {
    const gap = Math.min(1, k / 0.12) * 0.022;
    this.uniforms.uCool.value = Math.max(0, 1 - Math.max(0, k - 0.12) * 1.25);
    this.insideUniforms.uShow.value = k > 0.001 ? Math.max(0, 1 - Math.max(0, k - 0.12) * 16) * this.uniforms.uHeat.value : 0;
    for (const { mesh, home, away, spin, late } of this.parts) {
      const t = Math.max(0, (k - 0.12 - late * 0.4) / (0.88 - late * 0.4)), e = 1 - (1 - t) * (1 - t);
      const pivot = mesh.parent!;
      const dir = Math.hypot(away.x, away.y) || 1;
      pivot.position.set(home.x + (away.x / dir) * gap + away.x * e, home.y + (away.y / dir) * gap + away.y * e, away.z * e);
      pivot.rotation.set(spin.x * e, spin.y * e, spin.z * e);
    }
  }
}
