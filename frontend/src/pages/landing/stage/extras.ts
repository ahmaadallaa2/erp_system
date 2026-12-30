import { AdditiveBlending, BufferAttribute, BufferGeometry, type DataTexture, Mesh, Points, ShaderMaterial, Vector3 } from "three";
import { GOLD, HOT, LIGHT } from "./colors";
import { NODES } from "./spline";

type Pass = { value: number };

/** The light that falls from the line of the chart to its floor. It reads the thread itself, so it can never be beside it. */
export class Veil {
  readonly mesh: Mesh;
  readonly uniforms;
  constructor(line: DataTexture, uPass: Pass) {
    this.uniforms = { uLine: { value: line }, uPass, uFrom: { value: 0 }, uTo: { value: 1 }, uFloor: { value: -2 }, uShow: { value: 0 }, uLight: { value: LIGHT } };
    const N = 240, t = new Float32Array((N + 1) * 2), v = new Float32Array((N + 1) * 2), index: number[] = [];
    for (let i = 0; i <= N; i++) for (let k = 0; k < 2; k++) { t[i * 2 + k] = i / N; v[i * 2 + k] = k; if (i < N && !k) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3); }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array((N + 1) * 6), 3));
    g.setAttribute("aT", new BufferAttribute(t, 1)); g.setAttribute("aV", new BufferAttribute(v, 1)); g.setIndex(index);
    this.mesh = new Mesh(g, new ShaderMaterial({
      uniforms: this.uniforms, transparent: true, premultipliedAlpha: true, depthWrite: false, side: 2,
      vertexShader: `precision highp sampler2D; uniform sampler2D uLine; uniform float uFrom, uTo, uFloor; attribute float aT, aV; varying float vT, vV, vTall;
        void main() { float s = mix(uFrom, uTo, aT) * ${NODES - 1}.0; int i = int(floor(s));
          vec3 p = mix(texelFetch(uLine, ivec2(i, 0), 0).xyz, texelFetch(uLine, ivec2(min(i + 1, ${NODES - 1}), 0), 0).xyz, fract(s));
          vTall = p.y - uFloor; p.y = mix(p.y, uFloor, aV); p.z -= 0.03; vT = aT; vV = aV; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
      fragmentShader: `precision highp float; uniform float uShow, uPass; uniform vec3 uLight; varying float vT, vV, vTall;
        void main() { if (uPass > 0.5) discard; float on = smoothstep(vT, vT + 0.12, uShow * 1.13);
          float lines = 0.82 + 0.18 * step(0.5, fract(vT * 88.0));
          float a = pow(1.0 - vV, 1.6) * 0.34 * on * lines; gl_FragColor = vec4(uLight * a, a * 0.25); }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 45;
  }
}

/** One bead on the thread for each month. */
export class Beads {
  readonly points: Points;
  readonly uniforms;
  constructor(uPass: Pass) {
    this.uniforms = { uPass, uShow: { value: 0 }, uScale: { value: 1 }, uSize: { value: 1 }, uGold: { value: GOLD }, uHot: { value: HOT } };
    this.points = new Points(new BufferGeometry(), new ShaderMaterial({
      uniforms: this.uniforms, transparent: true, premultipliedAlpha: true, depthWrite: false, depthTest: false,
      vertexShader: `uniform float uShow, uScale, uSize; attribute float aK; varying float vOn, vLast;
        void main() { vOn = smoothstep(aK * 0.8, aK * 0.8 + 0.2, uShow); vLast = step(0.99, aK); vec4 v = viewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * v; gl_PointSize = uScale * uSize * (vLast > 0.5 ? 0.3 : 0.19) * vOn / -v.z; }`,
      fragmentShader: `precision highp float; uniform float uPass; uniform vec3 uGold, uHot; varying float vOn, vLast;
        void main() { float r = length(gl_PointCoord - 0.5) * 2.0; float a = smoothstep(1.0, 0.86, r) * vOn; if (a < 0.01) discard;
          vec3 c = mix(uHot, vec3(0.03, 0.06, 0.12), smoothstep(0.42, 0.52, r) * (1.0 - smoothstep(0.62, 0.72, r)));
          gl_FragColor = uPass > 0.5 ? vec4(uGold * a * (0.3 + vLast * 0.9), 1.0) : vec4(c * a, a); }`,
    }));
    this.points.frustumCulled = false; this.points.renderOrder = 60;
  }
  place(at: [number, number, number][]): void {
    const g = this.points.geometry;
    g.setAttribute("position", new BufferAttribute(new Float32Array(at.flat()), 3));
    g.setAttribute("aK", new BufferAttribute(new Float32Array(at.map((_, i) => i / (at.length - 1))), 1));
  }
}

/** Dust in the light. It stays where it is while the camera travels, so the distance can be felt. */
export class Dust {
  readonly points: Points;
  readonly uniforms;
  constructor(count: number, uPass: Pass) {
    this.uniforms = { uPass, uEye: { value: new Vector3() }, uTime: { value: 0 }, uScale: { value: 1 }, uShow: { value: 0 }, uLight: { value: LIGHT } };
    const g = new BufferGeometry(), p = new Float32Array(count * 3);
    let seed = 7;
    const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < p.length; i++) p[i] = next();
    g.setAttribute("position", new BufferAttribute(p, 3));
    this.points = new Points(g, new ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false, blending: AdditiveBlending,
      vertexShader: `uniform vec3 uEye; uniform float uTime, uScale; varying float vA;
        const vec3 BOX = vec3(20.0, 14.0, 16.0);
        void main() { vec3 p = position * BOX + vec3(sin(uTime * 0.1 + position.y * 40.0), uTime * 0.05, 0.0) * 0.4;
          p = mod(p - uEye + BOX * 0.5, BOX) - BOX * 0.5 + uEye; p.z -= 3.0;
          vec4 v = viewMatrix * vec4(p, 1.0); float d = -v.z; float out_ = abs(d - 11.5);
          gl_Position = projectionMatrix * v; gl_PointSize = uScale * (0.022 + out_ * 0.011) / max(d, 0.5);
          vA = (0.3 + 0.7 * fract(position.x * 91.0)) * (0.55 / (1.0 + out_ * 0.7)) * smoothstep(1.0, 4.0, d) * (0.6 + 0.4 * sin(uTime * 0.8 + position.z * 60.0)); }`,
      fragmentShader: `precision highp float; uniform vec3 uLight; uniform float uShow, uPass; varying float vA;
        void main() { if (uPass > 0.5) discard; float a = smoothstep(1.0, 0.2, length(gl_PointCoord - 0.5) * 2.0) * vA * uShow; gl_FragColor = vec4(uLight, a); }`,
    }));
    this.points.frustumCulled = false; this.points.renderOrder = 55;
  }
}
