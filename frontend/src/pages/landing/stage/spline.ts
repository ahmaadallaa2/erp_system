import { Vector3 } from "three";

/** Nodes of the one spline of the page. Every shape of the thread has exactly these, so any shape can become any other. */
export const NODES = 288;

/** One shape of the thread. All arrays have a value for each node. */
export interface Pose {
  xyz: Float32Array;
  /** How far the strands stand from the centre: small is a cord, large is loose strands. */
  loose: Float32Array;
  /** Thickness of a strand. */
  ply: Float32Array;
  /** Light of the thread, 0 to about 1. */
  light: Float32Array;
  /** After today each strand takes a course of its own: how much, and the week, 0 to 6. */
  fan: Float32Array;
  week: Float32Array;
  /** 1 where the thread is dashed, because it has not happened yet. */
  dash: Float32Array;
}

/** A knot of a shape: position, then looseness, thickness of a strand, light, and for the days after today fan, week and dash. */
export type Knot = [x: number, y: number, z: number, loose: number, ply: number, light: number, fan?: number, week?: number, dash?: number];
const CHANNELS = ["loose", "ply", "light", "fan", "week", "dash"] as const;

const cr = (a: number, b: number, c: number, d: number, t: number) =>
  0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);

function at(knots: Knot[], s: number, k: number): number {
  const i = Math.min(Math.floor(s), knots.length - 2);
  const get = (n: number) => knots[Math.max(0, Math.min(knots.length - 1, n))][k] ?? 0;
  return cr(get(i - 1), get(i), get(i + 1), get(i + 2), s - i);
}

/**
 * Turns knots into a pose with nodes at equal distances along the curve. `marks` are knots (by index) whose place on
 * the thread, 0 to 1, is needed later: where a sheet hangs. With `keep` they get exactly these places, so a sheet stays
 * at its point of the thread when one shape becomes another.
 */
export function pose(knots: Knot[], marks: number[] = [], keep?: number[]): { pose: Pose; at: number[] } {
  const FINE = 4000;
  const last = knots.length - 1;
  const length = new Float32Array(FINE + 1);
  let px = 0, py = 0, pz = 0;
  for (let i = 0; i <= FINE; i++) {
    const s = (i / FINE) * last;
    const x = at(knots, s, 0), y = at(knots, s, 1), z = at(knots, s, 2);
    if (i) length[i] = length[i - 1] + Math.hypot(x - px, y - py, z - pz);
    px = x; py = y; pz = z;
  }
  const total = length[FINE];
  const p = emptyPose();
  const place = marks.map((m) => length[Math.round((m / last) * FINE)]);
  const us = [0, ...(keep ?? []), 1], ls = [0, ...(keep ? place : []), total];
  let j = 0, seg = 0;
  for (let n = 0; n < NODES; n++) {
    const u = n / (NODES - 1);
    while (seg < us.length - 2 && u > us[seg + 1]) seg++;
    const want = ls[seg] + ((u - us[seg]) / (us[seg + 1] - us[seg])) * (ls[seg + 1] - ls[seg]);
    while (j < FINE - 1 && length[j + 1] < want) j++;
    const f = (want - length[j]) / Math.max(1e-6, length[j + 1] - length[j]);
    const s = ((j + f) / FINE) * last;
    p.xyz[n * 3] = at(knots, s, 0);
    p.xyz[n * 3 + 1] = at(knots, s, 1);
    p.xyz[n * 3 + 2] = at(knots, s, 2);
    CHANNELS.forEach((c, k) => { p[c][n] = Math.max(c === "ply" ? 0.002 : 0, at(knots, s, k + 3)); });
  }
  return { pose: p, at: keep ?? place.map((l) => l / total) };
}

const ease = (x: number) => { const c = Math.max(0, Math.min(1, x)); return c * c * c * (c * (c * 6 - 15) + 10); };

/**
 * The shape between two shapes. The change runs along the thread, from its first node to its last, so the thread is
 * pulled into the next shape and never fades from one to the other. `k` = 0 and 1 are exactly `a` and `b`. `lag` below 0
 * starts at the last node instead, 0 moves
 * every node with the scrollbar, so the thread leaves together with the words of the page.
 */
export function between(a: Pose, b: Pose, k: number, lag: number, out: Pose): void {
  for (let n = 0; n < NODES; n++) {
    const u = n / (NODES - 1);
    const far = Math.abs(lag), e = lag ? ease(k * (1 + far) - (lag > 0 ? u : 1 - u) * far) : k;
    for (let c = 0; c < 3; c++) out.xyz[n * 3 + c] = a.xyz[n * 3 + c] + (b.xyz[n * 3 + c] - a.xyz[n * 3 + c]) * e;
    for (const c of CHANNELS) out[c][n] = a[c][n] + (b[c][n] - a[c][n]) * e;
  }
}

export const emptyPose = (): Pose => {
  const one = () => new Float32Array(NODES);
  return { xyz: new Float32Array(NODES * 3), loose: one(), ply: one(), light: one(), fan: one(), week: one(), dash: one() };
};

/** A point of the thread, `u` from 0 to 1. */
export function pointAt(p: Pose, u: number, out: Vector3): Vector3 {
  const s = Math.max(0, Math.min(1, u)) * (NODES - 1);
  const i = Math.min(NODES - 2, Math.floor(s)), f = s - i, q = p.xyz;
  return out.set(
    q[i * 3] + (q[i * 3 + 3] - q[i * 3]) * f,
    q[i * 3 + 1] + (q[i * 3 + 4] - q[i * 3 + 1]) * f,
    q[i * 3 + 2] + (q[i * 3 + 5] - q[i * 3 + 2]) * f,
  );
}
