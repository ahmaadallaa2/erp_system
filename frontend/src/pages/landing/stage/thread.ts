import { BufferAttribute, BufferGeometry, DataTexture, FloatType, Mesh, NearestFilter, NormalBlending, RGBAFormat, ShaderMaterial, Vector3 } from "three";
import { EMBER, GOLD, HOT, LIGHT } from "./colors";
import { NODES, type Pose } from "./spline";
import type { Pluck } from "./pluck";

/** The thread is laid from six strands. The seal cracks in six lines, and each crack gives one of them. */
export const STRANDS = 6;

const vertex = /* glsl */ `
precision highp sampler2D;
uniform sampler2D uLine;      // rows: centre and looseness; strand, light, angle, fan; normal and week; length and dash
uniform float uTime, uPixel, uFocus, uBlur;
uniform float uPhase[${STRANDS}];
uniform float uCourse[${STRANDS * 7}]; // the course of each strand after today, in units of the scene, from their mean
attribute float aT, aSide, aStrand;
varying float vSide, vR, vSoft, vU, vLight, vTurn, vThin, vDepth, vTight, vLong, vDash;
const float LAST = ${NODES - 1}.0;

vec4 cell(int i, int row) { return texelFetch(uLine, ivec2(clamp(i, 0, ${NODES - 1}), row), 0); }

void main() {
  float s = aT * LAST;
  int i = int(min(floor(s), LAST - 1.0));
  float f = s - float(i);
  vec4 a = cell(i - 1, 0), b = cell(i, 0), c = cell(i + 1, 0), d = cell(i + 2, 0);
  vec4 centre = 0.5 * (2.0*b + (c - a)*f + (2.0*a - 5.0*b + 4.0*c - d)*f*f + (3.0*b - a - 3.0*c + d)*f*f*f);
  vec3 along = 0.5 * ((c.xyz - a.xyz) + 2.0*(2.0*a.xyz - 5.0*b.xyz + 4.0*c.xyz - d.xyz)*f + 3.0*(3.0*b.xyz - a.xyz - 3.0*c.xyz + d.xyz)*f*f);
  vec4 m0 = cell(i, 1), m1 = cell(i + 1, 1);
  vec4 more = mix(m0, m1, f);
  vec3 n = normalize(mix(cell(i, 2).xyz, cell(i + 1, 2).xyz, f));
  vec3 t = normalize(along);
  n = normalize(n - t * dot(n, t));
  vec3 bi = cross(t, n);

  float loose = max(centre.w, 0.0), r = more.x;
  float turn = more.z + uPhase[int(aStrand)];
  float tight = 1.0 - smoothstep(0.05, 0.32, loose);
  // Loose strands wander, each on its own way; a cord has no room for that.
  float own = aStrand * 2.39;
  float reach = loose * mix(0.62 + 0.38 * sin(own + aT * 7.0), 1.0, max(tight, 1.0 - smoothstep(0.0, 0.15, aT)));
  vec3 drift = (n * sin(aT * 13.0 + own * 1.7 + uTime * 0.35) + bi * cos(aT * 11.0 - own + uTime * 0.28)) * loose * 0.34 * (1.0 - tight) * smoothstep(0.0, 0.2, aT);
  float co = cos(turn), si = sin(turn);
  vec3 p = centre.xyz + (n * co + bi * si) * reach + drift;
  float fan = more.w;
  if (fan > 0.001) {
    float week = clamp(mix(cell(i, 2).w, cell(i + 1, 2).w, f), 0.0, 5.999);
    int w0 = int(floor(week)), row = int(aStrand) * 7;
    float wf = fract(week); wf = wf * wf * (3.0 - 2.0 * wf);
    p = mix(p, centre.xyz, fan) + vec3(0.0, mix(uCourse[row + w0], uCourse[row + w0 + 1], wf) * fan, (aStrand - 2.5) * 0.05 * fan);
  }
  // Direction of this strand, with the turn around the cord in it.
  vec3 dir = along + (bi * co - n * si) * reach * (m1.z - m0.z);

  vec4 view = viewMatrix * vec4(p, 1.0);
  vec3 tv = normalize((viewMatrix * vec4(dir, 0.0)).xyz);
  vec3 across = cross(tv, normalize(-view.xyz));
  float len = length(across);
  across = len > 1e-3 ? across / len : vec3(0.0, 1.0, 0.0);
  float dist = -view.z;
  float px = uPixel * dist;                             // one pixel, in units of the scene, at this depth
  float soft = abs(dist - uFocus) * uBlur + px * 0.75;  // a cheap depth of field: the edge opens with the distance
  float wide = max(r, px * 0.6);
  float half_ = wide + soft;
  view.xyz += across * aSide * half_;
  gl_Position = projectionMatrix * view;

  vSide = aSide * half_; vR = wide; vSoft = soft; vU = aT; vLight = more.y; vTurn = turn;
  vThin = r / wide; vDepth = dist; vTight = tight;
  vec4 far = mix(cell(i, 3), cell(i + 1, 3), f); vLong = far.x; vDash = far.y;
}`;

const fragment = /* glsl */ `
precision highp float;
uniform float uTip, uTime, uHead, uTail, uCore, uPass, uPower;
uniform vec3 uEmber, uGold, uLight, uHot;
varying float vSide, vR, vSoft, vU, vLight, vTurn, vThin, vDepth, vTight, vLong, vDash;

void main() {
  if (vU > uHead || vU < uTail) discard;
  float d = abs(vSide);
  float cover = 1.0 - smoothstep(vR - vSoft, vR + vSoft, d);
  cover *= min(1.0, pow(vR / max(vSoft, 1e-5), 0.85)) * vThin;
  float sharp = step(vSoft, vR * 0.7);
  if (uCore > 0.5 && (cover < 0.62 || sharp < 0.5 || vDash > 0.3)) discard;
  // What has not happened yet is dashed.
  float gap = abs(fract(vLong * 3.4) - 0.5) * 2.0;
  cover *= mix(1.0, smoothstep(0.40, 0.52, gap), smoothstep(0.4, 0.6, vDash));
  if (cover < 0.003) discard;

  float x = clamp(vSide / vR, -1.0, 1.0);
  float z = sqrt(1.0 - x * x);
  // Fibres: fine lines that run with the strand. They fade where a pixel cannot hold them.
  float hold = smoothstep(0.55, 0.12, vSoft / vR);
  float fibre = sin(asin(x) * 7.0 + vTurn * 3.0) * 0.5 + 0.5;
  fibre = mix(0.7, 0.45 + 0.55 * fibre, hold);
  // Light runs through it: short packets, always from the first node to the last.
  float run = fract(vLong * 0.11 - uTime * 0.16);
  float packet = exp(-pow((run - 0.5) * 9.0, 2.0));
  float tip = exp(-pow((uHead - vU) * uTip, 2.0)) * step(uHead, 0.999);
  float heat = vLight * (0.62 + 0.62 * packet) + tip * 1.4;

  vec3 col = mix(uEmber, uGold, smoothstep(0.0, 0.62, z * fibre + 0.1));
  col = mix(col, uLight, smoothstep(0.35, 1.0, z) * clamp(heat, 0.0, 1.0) * fibre);
  col = mix(col, uHot, smoothstep(0.62, 1.0, z) * clamp(heat - 0.38, 0.0, 1.0) * fibre);
  col *= 0.34 + 0.86 * clamp(heat, 0.0, 1.25);
  col *= uPower;

  if (uPass > 0.5) gl_FragColor = vec4(col * cover * heat, 1.0);
  else gl_FragColor = vec4(col * cover, cover);
}`;

export class Thread {
  readonly core: Mesh;
  readonly soft: Mesh;
  readonly uniforms;
  readonly texture: DataTexture;
  private data = new Float32Array(NODES * 4 * 4);

  constructor(segments: number, phases: number[], uPass: { value: number }) {
    this.texture = new DataTexture(this.data, NODES, 4, RGBAFormat, FloatType);
    this.texture.minFilter = this.texture.magFilter = NearestFilter;
    this.uniforms = {
      uLine: { value: this.texture }, uTip: { value: 34 }, uTime: { value: 0 }, uPixel: { value: 0.001 }, uFocus: { value: 11 }, uBlur: { value: 0.006 },
      uPhase: { value: phases }, uCourse: { value: new Array(STRANDS * 7).fill(0) as number[] }, uHead: { value: 0 }, uTail: { value: -1 }, uPass, uPower: { value: 1 },
      uEmber: { value: EMBER }, uGold: { value: GOLD }, uLight: { value: LIGHT }, uHot: { value: HOT },
    };
    const geometry = new BufferGeometry();
    const count = STRANDS * (segments + 1) * 2;
    const t = new Float32Array(count), side = new Float32Array(count), strand = new Float32Array(count);
    const index: number[] = [];
    let v = 0;
    for (let k = 0; k < STRANDS; k++) for (let i = 0; i <= segments; i++) {
      if (i < segments) index.push(v, v + 1, v + 2, v + 2, v + 1, v + 3);
      for (const s of [-1, 1]) { t[v] = i / segments; side[v] = s; strand[v] = k; v++; }
    }
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(count * 3), 3));
    geometry.setAttribute("aT", new BufferAttribute(t, 1));
    geometry.setAttribute("aSide", new BufferAttribute(side, 1));
    geometry.setAttribute("aStrand", new BufferAttribute(strand, 1));
    geometry.setIndex(index);
    // The middle of a strand writes depth, so strands and sheets hide each other. Its soft edge is drawn after, over them.
    const make = (core: number) => {
      const mesh = new Mesh(geometry, new ShaderMaterial({
        vertexShader: vertex, fragmentShader: fragment, uniforms: { ...this.uniforms, uCore: { value: core } },
        transparent: true, depthWrite: core === 1, premultipliedAlpha: true, blending: NormalBlending, side: 2,
      }));
      mesh.frustumCulled = false;
      mesh.renderOrder = core ? 50 : 51;
      return mesh;
    };
    this.core = make(1);
    this.soft = make(0);
  }

  private a = new Vector3();
  private b = new Vector3();
  private n = new Vector3();

  /** Sends a shape, moved by the touch on it, to the graphics card. */
  write(p: Pose, pluck: Pluck, time: number, breath: number, hum = 0): void {
    const { data, a, b, n } = this;
    const row1 = NODES * 4, row2 = NODES * 8, row3 = NODES * 12;
    for (let i = 0; i < NODES; i++) {
      const u = i / (NODES - 1);
      const sway = breath * 0.05 * (0.4 + Math.min(1, p.loose[i] * 2));
      data[i * 4] = p.xyz[i * 3] + pluck.shown[i * 2] + Math.sin(time * 0.5 + u * 11) * sway;
      data[i * 4 + 1] = p.xyz[i * 3 + 1] + pluck.shown[i * 2 + 1] + Math.cos(time * 0.43 + u * 9) * sway + (hum > 0.001 ? hum * Math.sin(u * 210 - time * 26) * Math.sin(time * 9 + u * 12) * 0.16 : 0);
      data[i * 4 + 2] = p.xyz[i * 3 + 2];
      data[i * 4 + 3] = p.loose[i];
    }
    // A frame that does not spin on its own is carried along the thread, and the turn of the strands is added to it.
    n.set(0, 1, 0);
    let turn = 0, long = 0;
    for (let i = 0; i < NODES; i++) {
      const i0 = Math.max(0, i - 1) * 4, i1 = Math.min(NODES - 1, i + 1) * 4;
      a.set(data[i1] - data[i0], data[i1 + 1] - data[i0 + 1], data[i1 + 2] - data[i0 + 2]);
      const ds = a.length() / (i1 - i0) * 4;
      a.normalize();
      n.addScaledVector(a, -n.dot(a));
      if (n.lengthSq() < 1e-6) n.copy(b.set(0, 0, 1)).addScaledVector(a, -a.z);
      n.normalize();
      const tight = 1 - Math.min(1, Math.max(0, (p.loose[i] - 0.04) / 0.3));
      if (i) { turn += ds * (0.35 + 7.5 * tight * tight); long += ds; }
      data[row1 + i * 4] = p.ply[i];
      data[row1 + i * 4 + 1] = p.light[i];
      data[row1 + i * 4 + 2] = turn;
      data[row1 + i * 4 + 3] = p.fan[i];
      data[row2 + i * 4] = n.x; data[row2 + i * 4 + 1] = n.y; data[row2 + i * 4 + 2] = n.z; data[row2 + i * 4 + 3] = p.week[i];
      data[row3 + i * 4] = long; data[row3 + i * 4 + 1] = p.dash[i];
    }
    this.uniforms.uTip.value = Math.max(20, long * 1.7);
    this.texture.needsUpdate = true;
  }

  /** Length of the thread up to this place. */
  along(u: number): number { return this.data[NODES * 12 + Math.round(Math.max(0, Math.min(1, u)) * (NODES - 1)) * 4]; }

  /** Where the thread really is in this frame, for the light that it throws. */
  sample(u: number, out: Vector3): Vector3 {
    const i = Math.round(Math.max(0, Math.min(1, u)) * (NODES - 1)) * 4;
    return out.set(this.data[i], this.data[i + 1], this.data[i + 2]);
  }
}
