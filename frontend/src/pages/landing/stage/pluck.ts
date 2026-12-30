import { type PerspectiveCamera, Vector3 } from "three";
import { NODES, type Pose } from "./spline";

const STEP = 1 / 120;

/**
 * The thread as a string under tension: a touch at one point travels along it, and whatever is tied to it feels the
 * touch when it arrives. This is the idea of the page, so it is simulated and not a canned wobble.
 */
export class Pluck {
  /** Displacement and speed of each node, x and y. */
  readonly d = new Float32Array(NODES * 2);
  readonly v = new Float32Array(NODES * 2);
  /** The displacement at the time of the frame. The string moves in steps of its own, which never fit the frames exactly. */
  readonly shown = new Float32Array(NODES * 2);
  private was = new Float32Array(NODES * 2);
  private left = 0;
  private v3 = new Vector3();

  step(dt: number): void {
    this.left = Math.min(this.left + dt, 0.05);
    const { d, v } = this;
    while (this.left >= STEP) {
      this.left -= STEP;
      this.was.set(d);
      for (let n = 1; n < NODES - 1; n++) {
        for (let c = 0; c < 2; c++) {
          const i = n * 2 + c;
          const pull = d[i + 2] - 2 * d[i] + d[i - 2];
          v[i] += (pull * 10200 - d[i] * 26 - v[i] * 2.1) * STEP;
        }
      }
      // Smooth the speed a little, or the shortest waves never settle.
      for (let n = 1; n < NODES - 1; n++) for (let c = 0; c < 2; c++) {
        const i = n * 2 + c;
        v[i] += (v[i - 2] + v[i + 2] - 2 * v[i]) * 0.06;
        d[i] += v[i] * STEP;
      }
    }
    const f = this.left / STEP;
    for (let i = 0; i < d.length; i++) this.shown[i] = this.was[i] + (d[i] - this.was[i]) * f;
  }

  /** Moves the thread where the pointer passes over it. Positions are in screen units from -1 to 1. */
  touch(p: Pose, camera: PerspectiveCamera, x: number, y: number, dx: number, dy: number): void {
    const aspect = camera.aspect;
    let best = 1e9, node = -1;
    for (let n = 2; n < NODES - 2; n += 2) {
      this.v3.set(p.xyz[n * 3], p.xyz[n * 3 + 1], p.xyz[n * 3 + 2]).project(camera);
      if (this.v3.z > 1 || Math.abs(this.v3.x) > 1.2) continue;
      const far = Math.hypot((this.v3.x - x) * aspect, this.v3.y - y);
      if (far < best) { best = far; node = n; }
    }
    const reach = 0.34;
    if (node < 0 || best > reach) return;
    const near = 1 - best / reach;
    this.push(node / (NODES - 1), dx * aspect * near * 26, dy * near * 26);
  }

  /** Adds speed around one point of the thread. */
  push(u: number, vx: number, vy: number): void {
    const mid = u * (NODES - 1), limit = 7;
    vx = Math.max(-limit, Math.min(limit, vx));
    vy = Math.max(-limit, Math.min(limit, vy));
    for (let n = Math.max(1, Math.floor(mid - 21)); n <= Math.min(NODES - 2, mid + 21); n++) {
      const w = Math.exp(-(((n - mid) / 8) ** 2));
      this.v[n * 2] += vx * w;
      this.v[n * 2 + 1] += vy * w;
    }
  }

  at(u: number, out: { x: number; y: number }, of: Float32Array = this.shown): void {
    const s = Math.max(0, Math.min(1, u)) * (NODES - 1), i = Math.min(NODES - 2, Math.floor(s)), f = s - i;
    out.x = of[i * 2] + (of[i * 2 + 2] - of[i * 2]) * f;
    out.y = of[i * 2 + 1] + (of[i * 2 + 3] - of[i * 2 + 1]) * f;
  }
}
