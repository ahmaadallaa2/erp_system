import { BufferAttribute, BufferGeometry, Group, Mesh, PlaneGeometry, ShaderMaterial, type Texture, Vector2, Vector3, Vector4 } from "three";
import { INK, LIGHT, NIGHT } from "./colors";

export const LAMPS = 14;

/** Shared by a sheet and its loose parts, so a part that has arrived lies exactly in its place. */
const vertex = /* glsl */ `
uniform vec2 uSize;
uniform float uBend, uRipple, uBuild;
uniform vec4 uLamps[${LAMPS}];
varying vec2 vUv;
varying float vLamp, vGraze, vDepth, vHere;
#ifdef PARTS
attribute float aOrder;
attribute vec2 aMid;
#endif
void main() {
  vUv = uv;
  vHere = 1.0;
  vec3 p = position;
  p.xy *= uSize;
  // A sheet that hangs from one hole: the far corner gives most.
  vec2 far = vec2(1.0 - uv.x, 1.0 - uv.y);
  p.z += uBend * (far.x * far.x * 0.7 + far.y * far.y) + uRipple * sin(far.x * 5.0 + far.y * 3.0) * (far.x + far.y) * 0.5;
#ifdef PARTS
  float b = clamp(uBuild * 2.3 - aOrder * 1.3, 0.0, 1.0);
  b = 1.0 - pow(1.0 - b, 3.0);
  float q = 1.0 - b;
  vec2 mid = aMid * uSize;
  float turn = q * (0.5 + aOrder * 0.5);
  vec2 d = p.xy - mid;
  p.x = mid.x + d.x * cos(turn) + q * (1.7 + aOrder);     // from the side the thread comes from
  p.y = p.y + q * (aOrder - 0.4) * 1.1;
  p.z += 0.012 + q * (2.6 - aOrder) + d.x * sin(turn);
  vHere = smoothstep(0.0, 0.35, b);
#endif
  vec4 world = modelMatrix * vec4(p, 1.0);
  vec3 n = normalize((modelMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz);
  float lamp = 0.0, graze = 0.0;
  for (int i = 0; i < ${LAMPS}; i++) {
    vec3 to = uLamps[i].xyz - world.xyz;
    float d2 = dot(to, to) + 0.05;
    lamp += uLamps[i].w * (0.25 + 0.75 * max(dot(n, to) / sqrt(d2), 0.0)) / (1.0 + d2 * 2.6);
    graze += uLamps[i].w / (1.0 + d2 * 14.0);
  }
  vLamp = lamp; vGraze = graze;
  vec4 view = viewMatrix * world;
  vDepth = -view.z;
  gl_Position = projectionMatrix * view;
}`;

const fragment = /* glsl */ `
precision highp float;
uniform sampler2D uMap;
uniform vec2 uSize, uHole;
uniform vec3 uGlow, uNight, uInk, uFlat;
uniform float uPass, uShow, uDim, uRadius, uBuild, uTied, uFocus, uSoft;
varying vec2 vUv;
varying float vLamp, vGraze, vDepth, vHere;
float box(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
void main() {
  vec2 p = (vUv - 0.5) * uSize;
  float px = max(length(vec2(dFdx(p.x), dFdy(p.x))), length(vec2(dFdx(p.y), dFdy(p.y))));
  float out_ = abs(vDepth - uFocus) * uSoft;                       // how far out of focus this sheet is
#ifdef PARTS
  if (uPass > 0.5) discard;
  float a = vHere * uShow;
  if (a < 0.01) discard;
  vec3 col = texture2D(uMap, vUv).rgb * (uDim + vec3(1.0, 0.86, 0.66) * min(vLamp, 1.5) * 0.5) + uGlow * vGraze * 0.1;
  col += uGlow * (1.0 - vHere) * 0.25;
#else
  float d = box(p, uSize * 0.5, uRadius);
  float edgePx = px * 0.4 + out_ * 0.02;
  float inside = 1.0 - smoothstep(-px - out_ * 0.02, edgePx, d);
  float eye = length(p - uHole);
  float hole = mix(1.0, smoothstep(0.052 - px, 0.052 + px, eye), uTied);
  float a = inside * uShow;
  if (a < 0.01) discard;
  if (uPass > 0.5) { gl_FragColor = vec4(uGlow * smoothstep(0.1, 0.05, eye) * 0.35 * uShow * uTied, 1.0); return; }

  vec3 ui = mix(uFlat, texture2D(uMap, vUv, out_ * 1.6).rgb, smoothstep(0.86, 1.0, uBuild));
  vec3 col = ui * (uDim + vec3(1.0, 0.86, 0.66) * min(vLamp, 1.5) * 0.5);
  col += uGlow * vGraze * 0.1;                                  // the sheet itself takes some of the light
  float edge = 1.0 - smoothstep(0.0, max(px * 1.6, 0.011), -d); // its thickness, lit where the thread is near
  col = mix(col, mix(uInk * 2.6, uGlow, clamp(vLamp * 0.8, 0.0, 1.0)), edge * 0.8);
  float ring = smoothstep(0.052, 0.058, eye) * (1.0 - smoothstep(0.082, 0.09, eye)) * uTied;
  col = mix(col, uGlow * 0.92, ring);
  col = mix(uNight * 0.6, col, hole);
#endif
  col = mix(col, uNight, smoothstep(12.0, 22.0, vDepth) * 0.75);
  gl_FragColor = vec4(col * a, a);
}`;

const shade = /* glsl */ `
precision highp float;
uniform vec2 uSize; uniform float uShow; varying vec2 vUv;
float box(vec2 p, vec2 b) { vec2 q = abs(p) - b; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0); }
void main() {
  float d = box((vUv - 0.5) * uSize * 1.5, uSize * 0.46);
  float a = (1.0 - smoothstep(-0.3, 0.55, d)) * 0.62 * uShow;
  gl_FragColor = vec4(vec3(0.008, 0.02, 0.045) * a, a);
}`;

/** The parts of a page as rectangles of their own, in the order in which they arrive. */
function loose(parts: [number, number, number, number][]): BufferGeometry {
  const position: number[] = [], uv: number[] = [], order: number[] = [], mid: number[] = [], index: number[] = [];
  parts.forEach(([x, y, w, h], k) => {
    const v = k * 4;
    for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const u = x + w * i, t = 1 - (y + h * j);
      uv.push(u, t); position.push(u - 0.5, t - 0.5, 0);
      order.push(parts.length > 1 ? k / (parts.length - 1) : 0);
      mid.push(x + w / 2 - 0.5, 0.5 - (y + h / 2));
    }
    index.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
  });
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute("aOrder", new BufferAttribute(new Float32Array(order), 1));
  g.setAttribute("aMid", new BufferAttribute(new Float32Array(mid), 2));
  g.setIndex(index);
  return g;
}

export interface Shared { uPass: { value: number }; uLamps: { value: Vector4[] }; uFocus: { value: number } }

/** One real page of the product, hung on the thread by a hole near its top right corner: Arabic papers are bound on the right. */
export class Sheet {
  /** The hole is the origin of the group, so the sheet swings around the thread. */
  readonly group = new Group();
  readonly uniforms;
  readonly size: Vector2;
  /** Swing around the hole, and its speed. */
  private swing = 0;
  private swingV = 0;
  private nod = 0;
  private nodV = 0;

  constructor(map: Texture, width: number, height: number, order: number, shared: Shared, parts?: [number, number, number, number][]) {
    this.size = new Vector2(width, height);
    const inset = Math.min(0.2, height * 0.16);
    const hole = new Vector2(width / 2 - inset, height / 2 - inset);
    this.uniforms = {
      uMap: { value: map }, uSize: { value: this.size }, uHole: { value: hole }, uBend: { value: 0.2 }, uRipple: { value: 0 },
      uGlow: { value: LIGHT }, uNight: { value: NIGHT }, uInk: { value: INK }, uFlat: { value: new Vector3(0.0745, 0.129, 0.227) }, // --color-page of the dark theme
      uShow: { value: 0 }, uDim: { value: 0.8 }, uRadius: { value: 0.09 }, uBuild: { value: 1 }, uTied: { value: 1 }, uSoft: { value: 0 },
      ...shared,
    };
    const look = { vertexShader: vertex, fragmentShader: fragment, uniforms: this.uniforms, transparent: true, premultipliedAlpha: true, side: 2 as const };
    const face = new Mesh(new PlaneGeometry(1, 1, 28, 20), new ShaderMaterial(look));
    const under = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({
      vertexShader: "uniform vec2 uSize; varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy * uSize * 1.5, 0.0, 1.0); }",
      fragmentShader: shade, uniforms: this.uniforms, transparent: true, premultipliedAlpha: true, depthWrite: false,
    }));
    face.position.set(-hole.x, -hole.y, 0);
    under.position.set(-hole.x + 0.12, -hole.y - 0.18, -0.22);
    under.renderOrder = order * 3;
    face.renderOrder = order * 3 + 1;
    this.group.add(under, face);
    if (parts) {
      const mesh = new Mesh(loose(parts), new ShaderMaterial({ ...look, defines: { PARTS: 1 }, depthWrite: false }));
      mesh.position.copy(face.position);
      mesh.renderOrder = order * 3 + 2;
      this.group.add(mesh);
    }
    for (const m of this.group.children) m.frustumCulled = false;
  }

  /** `vx`, `vy`: how fast the thread moves at the hole. */
  move(dt: number, vx: number, vy: number): void {
    const step = Math.min(dt, 1 / 30);
    this.swingV += (-vx * 1.5 + vy * 0.35 - this.swing * 30 - this.swingV * 2.6) * step;
    this.swing += this.swingV * step;
    this.nodV += (vy * 1.6 - this.nod * 24 - this.nodV * 2.4) * step;
    this.nod += this.nodV * step;
    this.uniforms.uRipple.value = Math.max(-0.12, Math.min(0.12, this.swingV * 0.05));
  }

  pose(at: Vector3, pitch: number, yaw: number, roll: number, free = 1): void {
    this.group.position.copy(at);
    this.group.rotation.set(pitch + this.nod * free, yaw + this.swing * 0.35 * free, roll + this.swing * free, "YXZ");
  }
}
