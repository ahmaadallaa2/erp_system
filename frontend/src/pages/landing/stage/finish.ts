import { type Camera, HalfFloatType, LinearFilter, Mesh, type Object3D, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, type WebGLRenderer, WebGLRenderTarget } from "three";
import { DEEP, INK, NIGHT } from "./colors";

const full = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";

/** The night behind everything, and the light around the thread. The light is blurred at a fraction of the size, so it is cheap on a phone. */
export class Finish {
  private quad = new Mesh(new PlaneGeometry(2, 2));
  private scene = new Scene();
  private camera = new OrthographicCamera();
  readonly source: WebGLRenderTarget;
  private a: WebGLRenderTarget; private b: WebGLRenderTarget; private c: WebGLRenderTarget; private d: WebGLRenderTarget;
  private blur = new ShaderMaterial({
    vertexShader: full, depthTest: false, depthWrite: false,
    uniforms: { uFrom: { value: null }, uStep: { value: new Vector2() } },
    fragmentShader: `precision highp float; uniform sampler2D uFrom; uniform vec2 uStep; varying vec2 vUv;
      void main() { vec3 c = texture2D(uFrom, vUv).rgb * 0.2270270;
        c += (texture2D(uFrom, vUv + uStep * 1.3846154).rgb + texture2D(uFrom, vUv - uStep * 1.3846154).rgb) * 0.3162162;
        c += (texture2D(uFrom, vUv + uStep * 3.2307692).rgb + texture2D(uFrom, vUv - uStep * 3.2307692).rgb) * 0.0702703;
        gl_FragColor = vec4(c, 1.0); }`,
  });
  private back = new ShaderMaterial({
    vertexShader: full, depthTest: false, depthWrite: false,
    uniforms: { uNight: { value: NIGHT }, uInk: { value: INK }, uDeep: { value: DEEP }, uAspect: { value: 1 }, uSpot: { value: new Vector2(0.3, 0.45) } },
    fragmentShader: `precision highp float; uniform vec3 uNight, uInk, uDeep; uniform float uAspect; uniform vec2 uSpot; varying vec2 vUv;
      float dust(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
      void main() { vec2 p = vec2((vUv.x - uSpot.x) * uAspect, vUv.y - uSpot.y);
        float r = length(p * vec2(0.8, 1.0));
        vec3 c = mix(uInk, uNight, smoothstep(0.1, 1.15, r)); c = mix(c, uDeep, 0.5 * exp(-r * r * 3.2));
        gl_FragColor = vec4(c + (dust(gl_FragCoord.xy) - 0.5) / 160.0, 1.0); }`,
  });
  readonly over = new ShaderMaterial({
    vertexShader: full, depthTest: false, depthWrite: false, transparent: true, premultipliedAlpha: true,
    uniforms: { uNear: { value: null }, uWide: { value: null }, uPower: { value: 1 } },
    fragmentShader: `precision highp float; uniform sampler2D uNear, uWide; uniform float uPower; varying vec2 vUv;
      float dust(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
      void main() { vec3 c = (texture2D(uNear, vUv).rgb * 0.5 + texture2D(uWide, vUv).rgb * vec3(0.95, 0.72, 0.45)) * uPower;
        c = c / (1.0 + c * 0.55);
        gl_FragColor = vec4(max(c + (dust(gl_FragCoord.xy) - 0.5) / 200.0, 0.0), 0.0); }`,
  });

  constructor() {
    const make = (depthBuffer = false) => new WebGLRenderTarget(4, 4, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer });
    this.source = make(true); this.a = make(); this.b = make(); this.c = make(); this.d = make();
    this.scene.add(this.quad);
    this.quad.frustumCulled = false;
  }

  size(w: number, h: number): void {
    const q = (n: number, by: number) => Math.max(4, Math.round(n / by));
    this.source.setSize(q(w, 2), q(h, 2));
    this.a.setSize(q(w, 4), q(h, 4)); this.b.setSize(q(w, 4), q(h, 4));
    this.c.setSize(q(w, 12), q(h, 12)); this.d.setSize(q(w, 12), q(h, 12));
    this.back.uniforms.uAspect.value = w / h;
  }

  spot(x: number, y: number): void { this.back.uniforms.uSpot.value.set(x, y); }

  private pass(r: WebGLRenderer, from: WebGLRenderTarget, to: WebGLRenderTarget, x: number, y: number) {
    this.blur.uniforms.uFrom.value = from.texture;
    this.blur.uniforms.uStep.value.set(x / to.width, y / to.height);
    this.quad.material = this.blur;
    r.setRenderTarget(to);
    r.render(this.scene, this.camera);
  }

  private blurAll(r: WebGLRenderer): void {
    this.pass(r, this.source, this.a, 1, 0); this.pass(r, this.a, this.b, 0, 1);
    this.pass(r, this.b, this.a, 1.6, 0); this.pass(r, this.a, this.b, 0, 1.6);
    this.pass(r, this.b, this.c, 1, 0); this.pass(r, this.c, this.d, 0, 1);
    this.pass(r, this.d, this.c, 2.2, 0); this.pass(r, this.c, this.d, 0, 2.2);
    r.setRenderTarget(null);
  }

  private drawBack(r: WebGLRenderer): void { this.quad.material = this.back; r.render(this.scene, this.camera); }

  private drawOver(r: WebGLRenderer): void {
    this.over.uniforms.uNear.value = this.b.texture; this.over.uniforms.uWide.value = this.d.texture;
    this.quad.material = this.over;
    r.render(this.scene, this.camera);
  }

  /** One frame: what gives light (`uPass` 1), its blur, the night, the scene (`uPass` 0) and the light over it. */
  frame(r: WebGLRenderer, scene: Scene, camera: Camera, uPass: { value: number }, dark: Object3D[] = []): void {
    uPass.value = 1;
    r.setRenderTarget(this.source);
    r.setClearColor(0, 1);
    r.clear();
    for (const o of dark) o.visible = false;
    r.render(scene, camera);
    for (const o of dark) o.visible = true;
    this.blurAll(r);
    uPass.value = 0;
    r.clear();
    this.drawBack(r);
    r.render(scene, camera);
    this.drawOver(r);
  }
}
