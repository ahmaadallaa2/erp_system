import { LinearFilter, LinearMipmapLinearFilter, type Object3D, PerspectiveCamera, Scene, SRGBColorSpace, Texture, Vector3, Vector4, WebGLRenderer } from "three";
import { PAGES } from "../images";
import { compose, type Composition, isPhone, phases } from "./composition";
import { Beads, Dust, Veil } from "./extras";
import { Finish } from "./finish";
import { Pluck } from "./pluck";
import { Seal } from "./seal";
import { PARTS } from "./parts";
import { LAMPS, Sheet } from "./sheets";
import { between, emptyPose, NODES, pointAt } from "./spline";
import { Thread } from "./thread";

/** What the timelines move. Nothing else changes the scene, so any moment of the page can be drawn again. */
export interface State {
  /** Which shape the thread has, as a number in Composition.poses. Between two of them it is on its way. */
  shape: number;
  /** How much of the thread is there, from its first node. */
  head: number;
  sealZ: number; sealTurn: number; sealShow: number; /** The light that crosses the seal, 0 to 1. */ gleam: number; crack: number; heat: number; broken: number; shock: number; shake: number;
  /** 0: the seal of the opening. 1: the seal at the end of the page. */
  place: number;
  /** Stop of the camera, and how much of the thread is there, both as numbers in the composition. */
  view: number; reach: number;
  /** The papers drift in; the thread ties them. */
  mess: number; pull: number;
  /** How far each page of Composition.stations is put together. */
  b0: number; b1: number; b2: number; b3: number; b4: number; b5: number; dash: number;
  /** The thread thinks; the light under the chart; its beads. */
  hum: number; veil: number; beads: number;
  /** The question: 0 where it is written, 1 above its answer. */
  asked: number;
}

export const atRest = (): State => ({ shape: 1, head: 1, sealZ: 0, sealTurn: 0, sealShow: 0, gleam: 0, crack: 0, heat: 0, broken: 1, shock: 0, shake: 0, place: 0, view: 0, reach: 0, mess: 0, pull: 0, b0: 0, b1: 0, b2: 0, b3: 0, b4: 0, b5: 0, dash: 1, hum: 0, veil: 0, beads: 0, asked: 0 });

const STEP_DOWN = 0.25;
const nextFrame = () => new Promise<void>((done) => { requestAnimationFrame(() => done()); setTimeout(done, 100); });

const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class Stage {
  readonly state: State = atRest();
  readonly renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(30, 1, 0.5, 60);
  private thread: Thread;
  private seal: Seal;
  private finish = new Finish();
  private pluck = new Pluck();
  private line = emptyPose();
  private plan!: Composition;
  private uPass = { value: 0 };
  private sheets: Sheet[] = [];
  private papers: Sheet[] = [];
  private stations: Sheet[] = [];
  private veil: Veil;
  private beads = new Beads(this.uPass);
  private dust: Dust;
  private uFocus = { value: 11 };
  private eye = new Vector3();
  /** Words of the page that hold on to a point of the scene. */
  private words: HTMLElement[];
  /** The pointer is on the seal at the end. */
  hover = false;
  /** Runs before each frame is drawn, on the same clock. */
  before?: (dt: number) => void;
  private warm = 0;
  private pages = new Map<string, Texture>();
  private lamps = { value: Array.from({ length: LAMPS }, () => new Vector4()) };
  private pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  private phone = false;
  private time = 0;
  private last = 0;
  private frame = 0;
  private running = false;
  private gone = false;
  private ratio = 1;
  /** For `govern`: frames counted and their time, the mean time before the last step down, and that no step helps. */
  private seen = 0;
  private spent = 0;
  private slower = 0;
  private even = false;

  /** `canvas` already has the context `gl`. `root` holds the words. */
  constructor(private canvas: HTMLCanvasElement, gl: WebGL2RenderingContext, root: HTMLElement) {
    this.words = [...root.querySelectorAll<HTMLElement>("[data-anchor]")];
    this.phone = isPhone(innerWidth, innerHeight);
    this.renderer = new WebGLRenderer({ canvas, context: gl, antialias: true });
    this.renderer.autoClear = false;
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.thread = new Thread(this.phone ? 1000 : 1700, phases, this.uPass);
    this.seal = new Seal(this.uPass, this.phone ? 768 : 1024);
    this.veil = new Veil(this.thread.texture, this.uPass);
    this.dust = new Dust(this.phone ? 130 : 300, this.uPass);
    this.scene.add(this.veil.mesh, this.beads.points, this.dust.points);
    this.scene.add(this.thread.core, this.thread.soft, this.seal.group, this.seal.shock);
    this.resize();
  }

  /** `calm`: one picture in a frame goes to the graphics card, because the page is already moving. */
  private async fetch(names: string[], calm = false): Promise<void> {
    const images = [...new Set(names)].filter((page) => !this.pages.has(page)).map((page) => {
      const image = new Image();
      image.src = PAGES[page];
      return { page, image, ready: image.decode() };
    });
    await Promise.all(images.map((i) => i.ready));
    for (const { page, image } of images) {
      if (calm) await nextFrame();
      if (this.gone) return;
      const t = new Texture(image);
      t.generateMipmaps = true;
      t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter;
      t.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      t.needsUpdate = true;
      this.renderer.initTexture(t);
      this.pages.set(page, t);
    }
  }

  /** The pages of the hero, before anything is shown. */
  async load(): Promise<void> {
    await this.fetch(this.plan.sheets.map((s) => s.page));
    this.hang();
  }

  /** The pages of the later scenes, when the first ones are up. */
  async loadRest(): Promise<void> {
    await this.fetch([...this.plan.papers, ...this.plan.stations].map((s) => s.page), true);
    this.hang();
    await nextFrame();
    if (!this.gone) this.warmUp();
  }

  /** Draws everything once, for the light and for the screen, so that nothing is seen for the first time in the middle of a scroll. */
  private warmUp(): void {
    const { scene, camera, renderer } = this;
    const away: Object3D[] = [];
    // Also what is outside the window now.
    scene.traverse((o) => { o.visible = true; if (o.frustumCulled) { o.frustumCulled = false; away.push(o); } });
    for (const target of [this.finish.source, null]) { renderer.setRenderTarget(target); renderer.render(scene, camera); }
    for (const o of away) o.frustumCulled = true;
    // Before this frame is shown, the scene as it is.
    this.draw(0);
    this.seen = 0;
  }

  private hang(): void {
    if (this.gone) return;
    for (const s of [...this.sheets, ...this.papers, ...this.stations]) this.scene.remove(s.group);
    const shared = { uPass: this.uPass, uLamps: this.lamps, uFocus: this.uFocus };
    const make = <T extends { page: string; size: number; ratio: number }>(list: T[], order: number, tune: (s: Sheet, h: T) => void, parts?: (h: T) => string | undefined): Sheet[] => list.flatMap((h, i) => {
      const map = this.pages.get(h.page), key = parts?.(h);
      if (!map) return [];
      const sheet = new Sheet(map, h.size, h.size * h.ratio, order + i, shared, key ? PARTS[key] : undefined);
      tune(sheet, h);
      sheet.group.visible = false;
      this.scene.add(sheet.group);
      return [sheet];
    });
    this.sheets = make(this.plan.sheets, 0, (s, h) => { s.uniforms.uDim.value = h.dim; });
    this.papers = make(this.plan.papers, 0, (s, h) => { s.uniforms.uRadius.value = h.radius; s.uniforms.uSoft.value = 0.6; });
    this.stations = make(this.plan.stations, 4, (s, h) => { s.uniforms.uDim.value = h.dim; s.uniforms.uBend.value = 0.08; }, (h) => h.parts);
    // The row of papers: the next one lies over the one before it.
    if (this.papers.length !== this.plan.papers.length) this.papers = [];
    if (this.stations.length !== this.plan.stations.length) this.stations = [];
  }

  resize(): void {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight;
    const was = this.phone;
    this.phone = isPhone(w, h);
    this.plan = compose(w, h);
    this.camera.aspect = w / h;
    this.camera.fov = this.plan.camera.fov;
    this.camera.position.set(0, 0, this.plan.camera.z);
    this.camera.updateProjectionMatrix();
    this.ratio = Math.min(devicePixelRatio, this.phone ? 1.5 : 1.75);
    this.applySize(w, h);
    this.finish.spot(...this.plan.spot);
    this.beads.place(this.plan.beads);
    this.thread.uniforms.uCourse.value = this.plan.courses;
    Object.assign(this.veil.uniforms.uFrom, { value: this.plan.veil.from }); Object.assign(this.veil.uniforms.uTo, { value: this.plan.veil.to }); Object.assign(this.veil.uniforms.uFloor, { value: this.plan.veil.y });
    if (this.sheets.length) {
      if (was !== this.phone) void this.load().then(() => this.loadRest()).then(() => this.draw(0));
      else this.hang();
    }
    if (!this.running) this.draw(0);
  }

  private applySize(w = this.canvas.clientWidth, h = this.canvas.clientHeight): void {
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(w, h, false);
    this.finish.size(w * this.ratio, h * this.ratio);
    this.beads.uniforms.uSize.value = this.phone ? 0.62 : 1;
    this.beads.uniforms.uScale.value = this.dust.uniforms.uScale.value = (h * this.ratio) / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    this.thread.uniforms.uPixel.value = (2 * Math.tan((this.camera.fov * Math.PI) / 360)) / (h * this.ratio);
  }

  /**
   * A device that cannot keep up gets fewer pixels, step by step. When a step does not help, the pixels are not what holds
   * it: a laptop that saves its battery draws 30 frames whatever we do. Then it gets them back.
   */
  private govern(dt: number): void {
    if (dt > 0.25 || this.even) return;
    if (++this.seen < 40) { this.spent = 0; return; }
    this.spent += dt;
    if (this.seen < 100) return;
    const mean = this.spent / 61;
    this.seen = 0;
    if (this.slower && mean > this.slower * 0.88) { this.ratio += STEP_DOWN; this.even = true; this.applySize(); return; }
    this.slower = 0;
    if (mean > 1 / 48 && this.ratio - STEP_DOWN >= 0.85) { this.slower = mean; this.ratio -= STEP_DOWN; this.applySize(); }
  }

  point(x: number, y: number): void {
    const p = this.pointer, nx = (x / innerWidth) * 2 - 1, ny = 1 - (y / innerHeight) * 2;
    if (this.state.head > 0.98) this.pluck.touch(this.line, this.camera, nx, ny, nx - p.x, ny - p.y);
    p.x = nx; p.y = ny;
  }

  /** The first touch of a finger has no movement before it. */
  place(x: number, y: number): void { this.pointer.x = (x / innerWidth) * 2 - 1; this.pointer.y = 1 - (y / innerHeight) * 2; }

  /** The film runs, in screens a second: the thread hangs back a little, most at the sheets. */
  drag(speed: number, dt: number): void { this.pluck.push(0.55, 0, Math.max(-2, Math.min(2, speed)) * 13 * dt); }

  /** A sheet that has just been tied pulls at the thread. */
  tie(i: number): void { const h = this.plan.sheets[i]; if (h) this.pluck.push(h.at, i % 2 ? 1.1 : -1.1, -2.6); }

  /** The head of the thread goes through the hole of a page. */
  touch(i: number): void { const h = this.plan.stations[i]; if (h?.at) this.pluck.push(h.at, -2.2, 1.6); }

  start(): void { if (this.running || this.gone) return; this.running = true; this.last = performance.now(); this.seen = 0; this.frame = requestAnimationFrame(this.loop); }
  /** The context itself is given back by who opened it. */
  dispose(): void { this.stop(); this.gone = true; this.renderer.dispose(); }
  stop(): void { this.running = false; cancelAnimationFrame(this.frame); }

  private loop = (now: number): void => {
    if (!this.running) return;
    const dt = (now - this.last) / 1000;
    this.last = now;
    this.govern(dt);
    const step = Math.min(dt, 0.05);
    this.before?.(step);
    this.draw(step);
    this.frame = requestAnimationFrame(this.loop);
  };

  private p = new Vector3();
  private speed = { x: 0, y: 0 };

  draw(dt: number): void {
    if (this.gone) return;
    const { state: s, plan, thread, camera, pointer, renderer } = this;
    this.time += dt;
    // The shape of the thread, from the one number of the timeline.
    const i = Math.max(0, Math.min(plan.poses.length - 2, Math.floor(s.shape)));
    between(plan.poses[i], plan.poses[i + 1], Math.max(0, Math.min(1, s.shape - i)), plan.lags[i], this.line);
    this.pluck.step(dt);

    const follow = 1 - Math.exp(-dt * 3.2);
    pointer.sx += (pointer.x - pointer.sx) * follow;
    pointer.sy += (pointer.y - pointer.sy) * follow;
    const drift = this.phone ? 0.12 : 0.34;
    const jolt = s.shake * 0.09;
    const stop = (list: [number, number][], at: number, c: 0 | 1) => { const n = Math.max(0, Math.min(list.length - 2, Math.floor(at))); return list[n][c] + (list[n + 1][c] - list[n][c]) * (at - n); };
    const ex = stop(plan.views, s.view, 0), ey = stop(plan.views, s.view, 1);
    // On the way between two stops the camera steps back a little and leans into the turn.
    const way = Math.sin(Math.PI * (s.view - Math.floor(s.view)));
    const lean = way * (this.phone ? 0.05 : 0.07);
    this.eye.set(ex, ey, 0);
    camera.position.set(ex + pointer.sx * drift + Math.sin(this.time * 91) * jolt - (this.phone ? 0 : lean * 9), ey + pointer.sy * drift * 0.6 + Math.cos(this.time * 77) * jolt + (this.phone ? lean * 9 : 0), plan.camera.z + way * 1.1);
    camera.lookAt(ex + pointer.sx * drift * 0.35, ey + pointer.sy * drift * 0.2, 0);
    camera.rotateZ(lean * 0.45);
    camera.updateMatrixWorld();

    thread.write(this.line, this.pluck, this.time, 1, s.hum * (this.phone ? 0.38 : 0.8));
    const u = thread.uniforms;
    u.uTime.value = this.time;
    const r = Math.max(0, Math.min(plan.reach.length - 2, Math.floor(s.reach)));
    const head = s.head * (plan.reach[r] + (plan.reach[r + 1] - plan.reach[r]) * (s.reach - r));
    u.uHead.value = head >= 0.9995 ? 1.001 : head;
    u.uFocus.value = this.uFocus.value = plan.focus; u.uBlur.value = plan.blur;
    thread.core.visible = thread.soft.visible = head > 0.001;

    // The thread lights what hangs on it: the lamps are spread over the part of it that can be seen.
    let first = 1, end = 0;
    const wide = 6.4 * Math.tan((camera.fov * Math.PI) / 360) * 2 * camera.aspect, tall = 5.2;
    for (let n = 0; n < NODES; n += 3) {
      if (Math.abs(this.line.xyz[n * 3] - ex) < wide && Math.abs(this.line.xyz[n * 3 + 1] - ey) < tall && this.line.xyz[n * 3 + 2] < 5) { const at = n / (NODES - 1); if (at < first) first = at; if (at > end) end = at; }
    }
    for (let n = 0; n < LAMPS; n++) {
      const at = first + ((end - first) * n) / (LAMPS - 1);
      thread.sample(at, this.p);
      const run = (((thread.along(at) * 0.11 - u.uTime.value * 0.16) % 1) + 1) % 1;
      this.lamps.value[n].set(this.p.x, this.p.y, this.p.z, at < head && end > first ? 0.34 + 0.3 * Math.exp(-(((run - 0.5) * 9) ** 2)) : 0);
    }

    this.sheets.forEach((sheet, n) => {
      const h = plan.sheets[n];
      const here = s.shape < 2.01 ? smooth(h.at - 0.03, h.at + 0.1, s.head) : 0;
      sheet.uniforms.uShow.value = smooth(0, 0.55, here);
      sheet.group.visible = sheet.uniforms.uShow.value > 0.004;
      if (!sheet.group.visible) return;
      this.swing(sheet, h.at, dt);
      sheet.pose(this.p, h.pitch + (1 - here) * 0.9, h.yaw + pointer.sx * 0.05, h.roll - (1 - here) * 0.12);
      sheet.uniforms.uBend.value = 0.1 + (1 - here) * 0.5;
    });

    // Scene 3. A paper drifts on its own until the thread has it.
    this.papers.forEach((sheet, n) => {
      const h = plan.papers[n], tied_ = plan.papers.filter((q) => !q.passes).length, turn = h.passes ? (n - tied_) / 9 : n / tied_;
      const k = smooth(0, 1, s.pull * 1.9 - turn * 0.9), come = smooth(0.025 * n, 0.6 + 0.025 * n, s.mess) * (h.passes ? 1 - smooth(0.6, 0.95, k) : 1), tied = h.passes ? 0 : smooth(0.82, 1, k);
      sheet.group.visible = come > 0.004 && s.view < 1;
      if (!sheet.group.visible) return;
      const [x, y, z, a, b, c] = h.loose, t = this.time;
      this.swing(sheet, h.at, dt);
      const free = 1 - k, arc = Math.sin(Math.PI * k);
      this.p.set(
        x * free + this.p.x * k + Math.sin(t * 0.31 + n * 2) * 0.12 * free + pointer.sx * (0.1 + (z + 3) * 0.05) * free,
        y * free + this.p.y * k + Math.cos(t * 0.27 + n * 1.7) * 0.14 * free - (1 - come) * 4.5,
        z * free + this.p.z * k + arc * 1.3 - (1 - come) * 3,
      );
      sheet.pose(this.p, (a + Math.sin(t * 0.4 + n) * 0.1) * free + arc * 0.5, (b + Math.sin(t * 0.33 + n * 3) * 0.16) * free + h.yaw * k - arc * 0.9, (c + Math.sin(t * 0.25 + n * 5) * 0.06) * free + h.roll * k, tied);
      sheet.uniforms.uShow.value = come;
      sheet.uniforms.uTied.value = tied;
      sheet.uniforms.uDim.value = 0.64 + 0.18 * k;
      sheet.uniforms.uBend.value = 0.06 + arc * 0.35 + 0.05 * free;
    });

    // Scenes 4 and 6. A page is put together where it stands.
    const built = [s.b0, s.b1, s.b2, s.b3, s.b4, s.b5];
    this.stations.forEach((sheet, n) => {
      const h = plan.stations[n], b = built[n], here = smooth(0, 0.32, b);
      sheet.group.visible = here > 0.004;
      if (!sheet.group.visible) return;
      this.speed.x = this.speed.y = 0;
      if (h.at) this.swing(sheet, h.at, dt, n === 5 ? 6 : 3);
      this.p.set(h.hole[0] + this.speed.x * 0.4, h.hole[1] + this.speed.y * 0.4, h.hole[2]);
      sheet.pose(this.p, (1 - here) * 0.7, h.yaw + pointer.sx * 0.05 + (1 - here) * 0.8, 0, 0.5);
      sheet.uniforms.uShow.value = here * (n === 4 ? s.dash : 1);
      sheet.uniforms.uTied.value = h.at ? 1 : 0;
      sheet.uniforms.uBuild.value = h.parts ? b : 1;
      sheet.uniforms.uBend.value = 0.05 + (1 - here) * 0.6;
    });

    this.veil.mesh.visible = s.veil > 0.002; this.veil.uniforms.uShow.value = s.veil;
    this.beads.points.visible = s.beads > 0.002; this.beads.uniforms.uShow.value = s.beads;
    this.dust.uniforms.uEye.value.copy(this.eye); this.dust.uniforms.uTime.value = this.time; this.dust.uniforms.uShow.value = smooth(1.2, 2, s.shape);
    this.dust.points.visible = s.shape > 1.2;

    const { seal } = this;
    seal.group.visible = s.sealShow > 0.002;
    seal.shock.visible = s.shock > 0.001 && s.shock < 0.999;
    if (seal.group.visible) {
      seal.break(s.broken);
      this.warm += ((this.hover ? 1 : 0) - this.warm) * (1 - Math.exp(-dt * 7));
      const [cx, cy, cz] = s.place ? plan.close.at : [0, 0, 0], turnX = this.warm * pointer.sy * 0.35, turnY = this.warm * pointer.sx * 0.9;
      seal.group.position.set(cx, cy, cz + s.sealZ + this.warm * 0.25);
      seal.shock.position.set(cx, cy, cz - 0.2);
      seal.group.rotation.set(-0.12 + s.sealTurn * 0.5 - turnX, 0.16 + s.sealTurn * 0.3 + turnY, s.sealTurn);
      seal.group.scale.setScalar(s.place ? plan.close.scale : plan.sealScale);
      seal.uniforms.uWarm.value = this.warm;
      seal.uniforms.uShow.value = s.sealShow; seal.uniforms.uCrack.value = s.crack; seal.uniforms.uHeat.value = s.heat; seal.uniforms.uGleam.value = s.gleam;
    }
    seal.shockUniforms.uGrow.value = s.shock;

    this.uPass.value = 1;
    renderer.setRenderTarget(this.finish.source);
    renderer.setClearColor(0, 1);
    renderer.clear();
    const hung = [...this.sheets, ...this.papers, ...this.stations];
    for (const sheet of hung) sheet.group.children[0].visible = false;
    renderer.render(this.scene, camera);
    for (const sheet of hung) sheet.group.children[0].visible = true;
    this.finish.blurAll(renderer);
    this.uPass.value = 0;
    renderer.clear();
    this.finish.drawBack(renderer);
    renderer.render(this.scene, camera);
    this.finish.drawOver(renderer);
    this.hold();
  }

  /** Moves a sheet with the thread at its hole. Leaves the place of the hole in `p` and its offset in `speed`. */
  private swing(sheet: Sheet, at: number, dt: number, less = 1): void {
    this.pluck.at(at, this.speed, this.pluck.v);
    sheet.move(dt, this.speed.x / less, this.speed.y / less);
    pointAt(this.line, at, this.p);
    this.pluck.at(at, this.speed);
    this.p.x += this.speed.x; this.p.y += this.speed.y;
  }

  /** Puts the words that belong to a point of the scene at that point. */
  private hold(): void {
    if (this.state.view < 3.5) return;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight, { anchors } = this.plan;
    for (const e of this.words) {
      const name = e.dataset.anchor!, a = anchors[name];
      if (!a) continue;
      this.p.set(...a);
      if (name === "ask") this.p.lerp(this.q.set(...anchors.asked), this.state.asked);
      this.p.project(this.camera);
      e.style.translate = `${((this.p.x + 1) / 2) * w}px ${((1 - this.p.y) / 2) * h}px`;
    }
  }
  private q = new Vector3();
}
