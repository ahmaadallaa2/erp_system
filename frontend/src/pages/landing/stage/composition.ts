import { crackAngles, HEART } from "./seal";
import { COURSES, RIYADH, SOLD } from "../content";
import { type Knot, pose, type Pose } from "./spline";

/** Where a sheet hangs and how it stands. `size` is its width in units of the scene. */
export interface Hang { page: string; at: number; size: number; ratio: number; pitch: number; yaw: number; roll: number; dim: number }

/** A scattered paper: where it drifts before the thread comes, and its place on the thread after. */
export interface Paper { page: string; ratio: number; size: number; at: number; loose: [number, number, number, number, number, number]; yaw: number; roll: number; radius: number; passes: boolean }

/** A page that stands in one place of the scene and is put together there. */
export interface Station { page: string; parts?: string; hole: [number, number, number]; at: number; size: number; ratio: number; yaw: number; dim: number }

export interface Composition {
  /** Shapes in the order of the page. The scroll timeline walks through them by number. */
  poses: Pose[];
  /** How far the change from a shape to the next runs behind along the thread. 0: with the scrollbar. */
  lags: number[];
  sheets: Hang[];
  papers: Paper[];
  /** Four steps of the deal, the dashboard, the decision. */
  stations: Station[];
  /** Places of the camera: home, four steps, question, dashboard, after today, close. */
  views: [number, number][];
  /** How much of the thread is there at each stop of the timeline. */
  reach: number[];
  /** Points of the scene that words of the page hold on to. */
  anchors: Record<string, [number, number, number]>;
  beads: [number, number, number][];
  /** The floor of the chart and the part of the thread that is its line. */
  veil: { y: number; from: number; to: number };
  /** The courses of demand after today, for each strand 7 weeks, as distance from their mean. */
  courses: number[];
  close: { at: [number, number, number]; scale: number };
  camera: { z: number; fov: number };
  focus: number;
  blur: number;
  sealScale: number;
  /** Centre of the light behind the scene, 0 to 1 from the left and the bottom. */
  spot: [number, number];
}

export const phases = crackAngles();

/** Shape 0: strands leave the cracks of the seal, one from each, and are laid into a cord on the way to the reader. */
function birth(way: Knot[], scale: number): Pose {
  const y = HEART.y * scale;
  return pose([[0, y, -0.1, 0, 0.022, 1], ...way]).pose;
}

/** The hero leaves with the page: this many screens, and as far in the scene. */
export const EXIT = 1.3;
const LIFT = 6.43 * EXIT;

const lift = (knots: Knot[], by: number): Knot[] => knots.map(([x, y, ...rest]) => [x, y + by, ...rest]);


const move = (knots: Knot[], dx: number, dy: number): Knot[] => knots.map(([x, y, ...rest]) => [x + dx, y + dy, ...rest]);

const LOW = Math.min(...RIYADH), HIGH = Math.max(...RIYADH);
const MEAN = COURSES[0].map((_, w) => COURSES.reduce((sum, c) => sum + c[w], 0) / COURSES.length);
const courses = (unit: number) => COURSES.flatMap((c) => c.map((v, w) => (v - MEAN[w]) * unit));

/** An overhand knot that has not been pulled yet (Shastri's curve), from the right to the left. */
function overhand(x: number, y: number, z: number, wide: number, tall: number, deep: number, ply: number): Knot[] {
  const out: Knot[] = [];
  for (let i = 0; i <= 20; i++) {
    const t = 2.12 - (i / 20) * 4.24;
    out.push([x + (t ** 3 - 3 * t) * wide, y - (t ** 4 - 4 * t * t) * tall, z + (t ** 5 - 10 * t) * deep, ply * 1.35, ply, 1]);
  }
  return out;
}

const desktop = (aspect: number): Composition => {
  // On a wide screen everything moves out with the edge; on a narrow one it stays together.
  const w = Math.min(1.2, Math.max(0.78, aspect / 1.6));
  const bound: Knot[] = [
    [11.5 * w, 2.9, -7.5, 1.3, 0.021, 0.6],
    [7.7 * w, 0.2, -6.6, 1.35, 0.021, 0.6],
    [4.3 * w, 1.6, -6.0, 0.95, 0.021, 0.66],
    [1.7 * w, 3.0, -5.0, 0.3, 0.023, 0.8],
    [0.05 * w, 2.72, -3.6, 0.032, 0.026, 0.84],   // 4: first hole
    [-0.38 * w, 2.16, -2.0, 0.03, 0.024, 0.8],  // 5
    [-0.74 * w, 1.6, -0.5, 0.027, 0.022, 0.8],  // 6
    [-1.06 * w, 1.0, 0.9, 0.024, 0.02, 0.9],    // 7: the page nearest to the reader
  ];
  const hero = pose([
    ...bound,
    [-0.72 * w, 0.15, 2.1, 0.024, 0.02, 1],
    [-0.46 * w, -0.85, 3.5, 0.024, 0.02, 1],
    [-0.42 * w, -2.6, 5.4, 0.024, 0.02, 0.9],
    [-0.6 * w, -5.2, 5.8, 0.024, 0.02, 0.9],
  ], [4, 5, 6, 7]);
  // The bound pages leave upwards with the words. The cord comes down from them and falls apart into its strands.
  const undone = pose([
    ...lift(bound, LIFT),
    [-0.8 * w, 5.4, 1.7, 0.024, 0.02, 1],
    [-0.45 * w, 3.7, 1.6, 0.028, 0.02, 1],
    [0.7 * w, 2.0, 0.7, 0.1, 0.021, 1],
    [1.5 * w, 0.6, -0.4, 0.42, 0.021, 0.95],
    [0.5 * w, -0.8, -1.0, 0.85, 0.021, 0.95],
    [-1.2 * w, -2.1, -0.8, 1.0, 0.021, 1],
    [-2.0 * w, -4.6, 0, 0.9, 0.021, 1],
  ], [4, 5, 6, 7], hero.at).pose;
  // Scenes 3 and 4 share one long shape: the papers hang in a row at its start, the four steps of the deal follow to the left.
  const WIDE = [1.5, 1.22, 1.75, 0.92, 1.62, 1.22, 1.08], row = WIDE.length, STEP = 9.2 * w, FIRST = -14.6 * w;
  const line: Knot[] = [[8.6 * w, 3.5, -2.6, 0.03, 0.022, 0.7], [6 * w, 2.7, -0.8, 0.028, 0.021, 0.95]];
  const tiedAt: number[] = [];
  let right = 4.92;
  for (let i = 0; i < row; i++) {
    const x = right - 0.2;
    // Through the hole from the front, then behind the paper, so its words stay free.
    tiedAt.push(line.length + 1);
    const y = 1.42 + 0.032 * x * x;
    line.push([(x + 0.13) * w, y + 0.02, 0.16, 0.026, 0.02, 0.9], [x * w, y, 0, 0.026, 0.02, 0.9], [(x - 0.13) * w, y - 0.02, -0.24, 0.026, 0.02, 0.9], [(x - WIDE[i] * 0.55) * w, 1.36 + 0.03 * x * x, -0.32, 0.026, 0.02, 0.85]);
    right -= WIDE[i] + 0.13;
  }
  const over = line.push([-6.3 * w, 2.6, -0.5, 0.026, 0.02, 0.9]) - 1;
  const gone = line.length;
  line.push([-8.2 * w, 0.6, -1.2, 0.026, 0.02, 0.9]);
  const steps = [0, 1, 2, 3].map((i) => FIRST - i * STEP);
  const holes: number[] = [];
  for (const x of steps) {
    line.push([x + 4.2 * w, -2.15, -1.3, 0.026, 0.02, 0.7], [x + 2.25 * w, -2.62, 0.2, 0.026, 0.02, 0.8], [x + 1.4 * w, -0.8, 0.8, 0.026, 0.02, 0.8], [x + 1.12 * w, 1.35, 0.7, 0.026, 0.02, 0.8]);
    holes.push(line.length);
    line.push([x + 0.72 * w, 1.98, 0, 0.026, 0.02, 0.85], [x - 0.8 * w, 1.1, -0.9, 0.026, 0.02, 0.9], [x - 2.9 * w, -0.3, -1.1, 0.026, 0.02, 0.8], [x - 4.6 * w, -1.75, -0.9, 0.026, 0.02, 0.8]);
  }
  const Q = steps[3] - 12 * w;
  line.push([Q + 3 * w, 0, -0.5, 0.026, 0.02, 0.9], [Q - 16 * w, 1, 0, 0.026, 0.02, 0.9]);
  const path = pose(line, [...tiedAt, over, ...holes, gone]);

  // Scene 5: the line under the question, and then the line of the chart.
  const under = 0.28;
  const ask = pose(move([
    [9 * w, -1.6, -2.2, 0.026, 0.02, 0.8], [6.2 * w, -0.35, -0.8, 0.024, 0.019, 0.9], [4.4 * w, under, 0, 0.02, 0.017, 1], [2.2 * w, under, 0, 0.02, 0.017, 1], [0, under, 0, 0.02, 0.017, 1],
    [-2.2 * w, under, 0, 0.02, 0.017, 1], [-4.4 * w, under, 0, 0.02, 0.017, 1], [-6.2 * w, 0.7, -0.8, 0.024, 0.019, 0.9], [-9 * w, 2, -2.2, 0.026, 0.02, 0.8]], Q, 0), [2, 6], [0.2, 0.8]).pose;
  const month = (i: number): [number, number] => [(4.35 - i * 0.79) * w, -1.85 + ((RIYADH[i] - LOW) / (HIGH - LOW)) * 2.5];
  const chart = pose(move([
    [22 * w, -3, -5, 0.026, 0.02, 0.4], [10 * w, -2.4, -3.4, 0.026, 0.02, 0.4], [6.2 * w, -1.2, -1.2, 0.024, 0.02, 0.6], ...RIYADH.map((_, i): Knot => [...month(i), 0, 0.022, 0.018, 1]),
    [-5.3 * w, month(11)[1] - 0.5, -0.7, 0.022, 0.018, 0.4], [-8.5 * w, month(11)[1] - 0.9, -3, 0.022, 0.018, 0.3], [-20 * w, -2, -5, 0.022, 0.018, 0.3]], Q, 0), [3, 14], [0.2, 0.8]);

  // Scene 6: units sold up to today, then the courses that demand may take, tied again into one decision.
  const D = Q - 13 * w, F = D - 8.2 * w, TODAY = F + 2.55 * w, unit = 0.088;
  const past = SOLD.map((v, i): Knot => [TODAY + (SOLD.length - 1 - i) * 0.66 * w, -1.45 - (38 - v) * 0.045, 0.3, 0.022, 0.019, 1]);
  const after = MEAN.map((v, k): Knot => [TODAY - k * 0.55 * w, -1.45 + v * unit, 0.3, 0.02, 0.0165, 1, k ? 1 : 0, k, k ? 1 : 0]);
  const buy: [number, number, number] = [F - 1.55 * w, 1.62, 0];
  const demand = pose([
    [TODAY + 28 * w, -4.4, -2, 0.026, 0.02, 0.6], [TODAY + 18 * w, -3.7, -0.6, 0.026, 0.02, 0.6], [TODAY + 12.6 * w, -3.3, 0.1, 0.024, 0.02, 0.8], ...past, ...after.slice(1),
    [F - 1.18 * w, 1.3, 0.5, 0.028, 0.019, 1, 0, 6, 0], [...buy, 0.024, 0.019, 1], [F - 2.6 * w, 0.8, -1, 0.024, 0.019, 0.8], [F - 18 * w, -1.6, -3, 0.024, 0.019, 0.8]], [18, 26], [0.48, 0.84]);

  // Scene 7: the knot, pulled tight, and the cord tied behind the seal.
  const E = F - 13 * w, sealY = 0.1;
  const knot = pose([[E + 10 * w, 1.6, -2, 0.03, 0.024, 0.9], [E + 5 * w, 0.4, -0.6, 0.03, 0.024, 1], ...overhand(E, 0.1, 0.3, 0.66, 0.5, 0.075, 0.024), [E - 5 * w, 0.4, -0.6, 0.03, 0.024, 1], [E - 10 * w, 1.6, -2, 0.03, 0.024, 0.9]]).pose;
  const tight = pose([[E + 10 * w, 1.2, -2, 0.03, 0.022, 0.9], [E + 4 * w, 0.2, -0.5, 0.028, 0.022, 1], ...overhand(E, sealY, 0, 0.15, 0.115, 0.03, 0.02), [E - 4 * w, 0.2, -0.5, 0.028, 0.022, 1], [E - 10 * w, 1.2, -2, 0.03, 0.022, 0.9]]).pose;
  const tied = pose([
    [E + 10 * w, 2.4, -3, 0.03, 0.022, 0.9], [E + 5.2 * w, 0.2, -1.2, 0.028, 0.022, 1], [E + 2.4, -0.35, -0.6, 0.028, 0.022, 1], [E, sealY - 0.1, -0.45, 0.028, 0.022, 1],
    [E - 1.9, sealY + 0.95, -0.35, 0.028, 0.022, 1], [E - 2.75, sealY + 0.35, -0.2, 0.028, 0.022, 1], [E - 1.8, sealY - 0.4, -0.3, 0.028, 0.022, 1], [E, sealY, -0.4, 0.028, 0.022, 1],
    [E + 1.8, sealY + 1.0, -0.35, 0.028, 0.022, 1], [E + 2.75, sealY + 0.45, -0.2, 0.028, 0.022, 1], [E + 1.8, sealY - 0.35, -0.3, 0.028, 0.022, 1], [E, sealY - 0.1, -0.45, 0.028, 0.022, 1],
    [E - 2.4, -0.45, -0.6, 0.028, 0.022, 1], [E - 5.2 * w, 0.1, -1.2, 0.028, 0.022, 1], [E - 10 * w, 2.4, -3, 0.03, 0.022, 0.9]]).pose;

  const paper = (page: string, i: number, ratio: number, size: number, loose: Paper["loose"], radius = 0.02): Paper => ({ page, ratio, size: size * w, passes: i < 0, at: i < 0 ? path.at[path.at.length - 1] : path.at[i], loose: [loose[0] * w, ...loose.slice(1)] as Paper["loose"], yaw: 0.16, roll: (i % 2 ? 1 : -1) * 0.02, radius });
  const step = (page: string, i: number): Station => ({ page: "flow-" + page, parts: page, hole: [line[holes[i]][0], line[holes[i]][1], 0], at: path.at[row + 1 + i], size: 5.15 * w, ratio: 0.88, yaw: 0.1, dim: 1.08 });
  const sheet = (page: string, i: number, size: number, dim: number, ratio = 0.72): Hang => ({ page, at: hero.at[i], size, ratio, pitch: -0.02, yaw: 0.3 - i * 0.035, roll: -0.022 + i * 0.012, dim });
  return {
    poses: [birth([
      [-0.05, 0.5, 0.15, 0.75, 0.022, 1], [-0.55, 0.36, 0.7, 1.05, 0.022, 1], [-1.35, 0.1, 1.4, 0.6, 0.022, 1], [-1.85, -0.3, 2.2, 0.12, 0.021, 1],
      [-1.7, -0.95, 3.1, 0.03, 0.02, 1], [-1.0, -1.55, 4.2, 0.024, 0.02, 1], [-0.42, -2.4, 5.6, 0.024, 0.02, 1]], 1.62), hero.pose, undone, path.pose, ask, chart.pose, demand.pose, knot, tight, tied],
    lags: [0.7, 0, 0.4, -0.35, 0.45, -0.35, -0.35, 0.3, 0.4],
    sheets: [sheet("quotation", 0, 4.5, 0.62), sheet("invoice", 1, 4.5, 0.68), sheet("receipt", 2, 4.5, 0.76), sheet("dashboard", 3, 5 * Math.max(0.92, w), 0.92, 0.8)],
    papers: [
      paper("mess-chat1", 0, 0.302, WIDE[0], [3.5, 2.3, -1.6, 0.1, -0.3, 0.12], 0.12),
      paper("mess-invoice", 1, 1.318, WIDE[1], [-3.2, 1.0, 2.0, 0.15, 0.45, -0.24]),
      paper("mess-excel", 2, 0.695, WIDE[2], [-3.6, -1.7, 0.6, -0.2, 0.35, 0.17], 0.04),
      paper("mess-slip", 3, 1.7, WIDE[3], [-0.75, 0.2, -1.2, -0.2, -0.5, 0.3]),
      paper("mess-chat2", 4, 0.412, WIDE[4], [-1.5, -2.2, 2.6, 0.1, 0.25, 0.1], 0.12),
      paper("mess-price", 5, 1.229, WIDE[5], [-1.9, 2.4, 0.4, 0.2, -0.35, 0.22]),
      paper("mess-note", 6, 1.002, WIDE[6], [3.4, -2.0, 1.4, -0.25, -0.4, -0.2]),
      // These only pass by: the thread takes them along to the left.
      paper("mess-voice", -1, 0.305, 1.6, [0.6, 2.6, -2.6, 0.2, 0.3, -0.13], 0.12),
      paper("mess-invoice", -1, 1.318, 1.3, [-5.4, 0.2, -4.5, 0.3, 0.5, 0.35]),
      paper("mess-slip", -1, 1.7, 0.9, [2.2, -2.6, -4, -0.3, 0.6, -0.3]),
      paper("mess-excel", -1, 0.695, 1.7, [4.9, 3.0, -5, 0.2, -0.5, -0.2], 0.04),
      paper("mess-price", -1, 1.229, 1.25, [-2.4, -0.6, -5.2, 0.3, 0.4, -0.35]),
      paper("mess-note", -1, 1.002, 1.0, [-5.6, 3.1, -3.4, 0.2, 0.5, 0.25]),
      paper("mess-chat1", -1, 0.302, 1.5, [-4.7, -3.1, -2.8, 0.1, 0.4, -0.12], 0.12),
    ],
    stations: [
      step("quotation", 0), step("invoice", 1), step("stock", 2), step("receipt", 3),
      { page: "dashboard", hole: [D + 1.5 * w, 2.2, -1.5], at: 0, size: 6.4 * w, ratio: 0.8, yaw: 0.12, dim: 0.92 },
      { page: "flow-decision", parts: "decision", hole: buy, at: demand.at[1], size: 4.3 * w, ratio: 0.88, yaw: 0.14, dim: 1.08 },
    ],
    views: [[0, 0], ...steps.map((x): [number, number] => [x, 0]), [Q, 0], [D, 0], [F, 0], [E, 0]],
    reach: [1, path.at[row], ...path.at.slice(row + 1, row + 5), 1, demand.at[0], 1],
    anchors: {
      ask: [Q + 4.4 * w, under, 0], asked: [Q + 4.4 * w, 1.72, 0],
      first: [Q + month(0)[0], -2.2, 0], peak: [Q + month(10)[0], month(10)[1] + 0.2, 0], last: [Q + month(11)[0], month(11)[1] - 0.22, 0], months: [Q + month(11)[0], -2.2, 0], month10: [Q + month(10)[0], -2.2, 0], month6: [Q + month(6)[0], -2.2, 0], month3: [Q + month(3)[0], -2.2, 0],
      today: [TODAY, -1.45, 0.3], range: [TODAY - 2.0 * w, -2.0, 0.3], sold: [TODAY + 1.9 * w, -2.35, 0.3],
    },
    beads: RIYADH.map((_, i) => [Q + month(i)[0], month(i)[1], 0.04]),
    veil: { y: -1.95, from: chart.at[0], to: chart.at[1] },
    courses: courses(unit),
    close: { at: [E, sealY, 0.5], scale: 1.32 },
    camera: { z: 12, fov: 30 }, focus: 11.2, blur: 0.014, sealScale: 1.62, spot: [0.3, 0.42],
  };
};

const phone = (aspect: number): Composition => {
  const w = Math.min(1.5, Math.max(0.9, aspect / 0.462));
  const bound: Knot[] = [
    [3.6 * w, 4.4, -6.5, 0.7, 0.017, 0.6],
    [1.4 * w, 3.1, -6.2, 0.8, 0.017, 0.6],
    [-1.5 * w, 1.9, -5.6, 0.55, 0.017, 0.62],
    [-0.5 * w, 0.4, -4.6, 0.2, 0.018, 0.8],
    [1.12 * w, -0.28, -3.3, 0.026, 0.02, 0.8],  // 4: first hole
    [1.08 * w, -0.66, -2.0, 0.024, 0.019, 0.8],
    [1.0 * w, -1.04, -0.8, 0.022, 0.018, 0.8],
    [0.9 * w, -1.44, 0.3, 0.02, 0.016, 0.95],    // 7: the page nearest to the reader
  ];
  const hero = pose([
    ...bound,
    [0.98 * w, -1.85, 1.6, 0.02, 0.016, 1],
    [1.02 * w, -2.3, 3.0, 0.02, 0.016, 0.95],
    [0.7 * w, -3.2, 5.0, 0.02, 0.016, 0.9],
  ], [4, 5, 6, 7]);
  const undone = pose([
    ...lift(bound, LIFT),
    [1.02 * w, 4.2, 1.3, 0.02, 0.016, 1],
    [1.06 * w, 2.6, 1.3, 0.022, 0.016, 1],
    [0.85 * w, 1.25, 1.0, 0.05, 0.017, 1],
    [-0.1 * w, 0.15, 0.3, 0.22, 0.017, 0.95],
    [-0.5 * w, -1.1, -0.4, 0.42, 0.017, 0.95],
    [0.25 * w, -2.6, -0.5, 0.48, 0.017, 1],
    [-0.3 * w, -5.0, 0, 0.5, 0.017, 1],
  ], [4, 5, 6, 7], hero.at).pose;
  // The papers hang under each other, and the deal goes down the screen, as a thumb does.
  const row = 6, STEP = 8.4, FIRST = -11.4;
  const line: Knot[] = [[2.6 * w, 4.6, -2.6, 0.024, 0.016, 0.7], [1.5 * w, 2.6, -1.2, 0.022, 0.016, 0.9]];
  for (let i = 0; i < row; i++) line.push([(1.12 - i * 0.012) * w, 0.98 - i * 0.6, -1.1 + i * 0.32, 0.02, 0.015, 0.95]);
  line.push([1.2 * w, -3.7, 0.7, 0.02, 0.015, 0.9]);
  const steps = [0, 1, 2, 3].map((i) => FIRST - i * STEP);
  const holes: number[] = [];
  for (const y of steps) {
    line.push([-0.8 * w, y + 4.6, -2.6, 0.02, 0.016, 0.6], [0.9 * w, y + 3.3, -3.0, 0.02, 0.016, 0.35], [1.42 * w, y + 2.0, -1.2, 0.02, 0.016, 0.6], [1.28 * w, y + 1.3, 0.5, 0.02, 0.016, 1]);
    holes.push(line.length);
    line.push([1.02 * w, y + 0.92, 0, 0.02, 0.016, 1], [0.2 * w, y + 0.1, -0.9, 0.02, 0.016, 0.9], [-0.8 * w, y - 1.4, -1.0, 0.02, 0.016, 0.9], [-1.1 * w, y - 2.8, -0.8, 0.02, 0.016, 0.9]);
  }
  const Q = steps[3] - 9.5;
  line.push([0, Q + 2, -0.5, 0.02, 0.016, 0.9], [0.5 * w, Q - 4, 0, 0.02, 0.016, 0.9]);
  const path = pose(line, [...Array.from({ length: row }, (_, i) => i + 2), row + 2, ...holes, row + 3]);

  const under = 0.1;
  const ask = pose(move([
    [3.4 * w, -1.4, -2.2, 0.02, 0.016, 0.8], [2.1 * w, -0.4, -0.8, 0.018, 0.015, 0.9], [1.3 * w, under, 0, 0.015, 0.013, 1], [0.6 * w, under, 0, 0.015, 0.013, 1], [0, under, 0, 0.015, 0.013, 1],
    [-0.6 * w, under, 0, 0.015, 0.013, 1], [-1.3 * w, under, 0, 0.015, 0.013, 1], [-2.1 * w, 0.6, -0.8, 0.018, 0.015, 0.9], [-3.4 * w, 1.8, -2.2, 0.02, 0.016, 0.8]], 0, Q), [2, 6], [0.2, 0.8]).pose;
  const month = (i: number): [number, number] => [(1.24 - i * 0.225) * w, -2.1 + ((RIYADH[i] - LOW) / (HIGH - LOW)) * 1.5];
  const chart = pose(move([
    [10 * w, -3, -5, 0.02, 0.016, 0.4], [4 * w, -2.6, -3.4, 0.02, 0.016, 0.4], [2 * w, -1.8, -1, 0.018, 0.015, 0.6], ...RIYADH.map((_, i): Knot => [...month(i), 0, 0.0155, 0.013, 1]),
    [-1.62 * w, month(11)[1] - 0.25, -0.6, 0.016, 0.014, 0.4], [-3.4 * w, month(11)[1] - 0.6, -3, 0.016, 0.014, 0.3], [-9 * w, -2.6, -5, 0.016, 0.014, 0.3]], 0, Q), [3, 14], [0.2, 0.8]);

  const DX = -4.5 * w, F = DX - 3.3 * w, TODAY = F + 1.0 * w, unit = 0.049;
  const past = SOLD.map((v, i): Knot => [TODAY + (SOLD.length - 1 - i) * 0.3 * w, Q - 0.4 - (38 - v) * 0.032, 0.5, 0.017, 0.0145, 1]);
  const after = MEAN.map((v, k): Knot => [TODAY - k * 0.33 * w, Q - 0.4 + v * unit, 0.5, 0.016, 0.0125, 1, k ? 1 : 0, k, k ? 1 : 0]);
  const buy: [number, number, number] = [F + 0.98 * w, Q - 1.05, 0];
  const demand = pose([
    [TODAY + 12 * w, Q - 2, -2, 0.02, 0.016, 0.6], [TODAY + 6.2 * w, Q - 1.6, 0, 0.02, 0.016, 0.8], ...past, ...after.slice(1),
    [F - 1.5 * w, Q + 0.42, 0, 0.02, 0.015, 1, 0, 6, 0], [F - 0.9 * w, Q - 0.4, -0.9, 0.02, 0.015, 0.8], [F + 0.5 * w, Q - 0.62, -0.5, 0.02, 0.015, 0.9], [F + 1.22 * w, Q - 0.76, 0.35, 0.02, 0.015, 1],
    [...buy, 0.02, 0.015, 1], [F, Q - 1.7, -0.9, 0.02, 0.015, 0.8], [F - 1 * w, Q - 4.5, -1.5, 0.02, 0.015, 0.8]], [17, 28], [0.44, 0.88]);

  const E = Q - 11, sealY = 0.12;
  const knot = pose([[F + 3 * w, E + 3.4, -2, 0.022, 0.018, 0.9], [F + 1.9 * w, E + 1, -0.5, 0.022, 0.018, 1], ...overhand(F, E + 0.1, 0.2, 0.36, 0.5, 0.06, 0.018), [F - 1.9 * w, E + 1, -0.5, 0.022, 0.018, 1], [F - 3 * w, E + 3.4, -2, 0.022, 0.018, 0.9]]).pose;
  const tight = pose([[F + 3 * w, E + 2.4, -2, 0.022, 0.017, 0.9], [F + 1.5 * w, E + 0.5, -0.5, 0.022, 0.017, 1], ...overhand(F, E + sealY, 0, 0.1, 0.1, 0.025, 0.016), [F - 1.5 * w, E + 0.5, -0.5, 0.022, 0.017, 1], [F - 3 * w, E + 2.4, -2, 0.022, 0.017, 0.9]]).pose;
  const tied = pose([
    [F + 3.4 * w, E + 3.6, -3, 0.022, 0.017, 0.9], [F + 1.9 * w, E + 0.9, -1.2, 0.02, 0.017, 1], [F + 1.0, E - 0.5, -0.6, 0.02, 0.017, 1], [F, E + sealY, -0.45, 0.02, 0.017, 1],
    [F - 0.95, E + 1.05, -0.35, 0.02, 0.017, 1], [F - 1.36, E + 0.6, -0.25, 0.02, 0.017, 1], [F - 1.0, E - 0.15, -0.3, 0.02, 0.017, 1], [F, E + sealY, -0.4, 0.02, 0.017, 1],
    [F + 0.95, E + 1.1, -0.35, 0.02, 0.017, 1], [F + 1.36, E + 0.65, -0.25, 0.02, 0.017, 1], [F + 1.0, E - 0.1, -0.3, 0.02, 0.017, 1], [F, E + sealY, -0.45, 0.02, 0.017, 1],
    [F - 1.0, E - 0.7, -0.6, 0.02, 0.017, 1], [F - 1.9 * w, E - 2.2, -1.2, 0.02, 0.017, 1], [F - 3 * w, E - 5, -2, 0.022, 0.017, 0.9]]).pose;

  const paper = (page: string, i: number, ratio: number, size: number, loose: Paper["loose"], radius = 0.02): Paper => ({ page, ratio, size: size * w, passes: i < 0, at: i < 0 ? path.at[path.at.length - 1] : path.at[i], loose: [loose[0] * w, ...loose.slice(1)] as Paper["loose"], yaw: 0.12, roll: (i % 2 ? 1 : -1) * 0.025, radius });
  const step = (page: string, i: number): Station => ({ page: `flow-${page}-m`, parts: page + "-m", hole: [line[holes[i]][0], line[holes[i]][1], 0], at: path.at[row + 1 + i], size: 2.56 * w, ratio: 640 / 480, yaw: 0.08, dim: 1.08 });
  const sheet = (page: string, i: number, dim: number, ratio = 488 / 390): Hang => ({ page: page + "-m", at: hero.at[i], size: 2.36 * w, ratio, pitch: -0.03, yaw: 0.2 - i * 0.03, roll: -0.03 + i * 0.014, dim });
  return {
    poses: [birth([
      [0.02, 0.28, 0.12, 0.46, 0.018, 1], [0.1, 0, 0.6, 0.66, 0.018, 1], [0.32, -0.5, 1.2, 0.36, 0.018, 1], [0.62, -0.95, 1.8, 0.07, 0.017, 1],
      [0.85, -1.45, 2.5, 0.022, 0.016, 1], [0.95, -2.0, 3.4, 0.02, 0.016, 1], [0.7, -3.2, 5.0, 0.02, 0.016, 1]], 0.98), hero.pose, undone, path.pose, ask, chart.pose, demand.pose, knot, tight, tied],
    lags: [0.7, 0, 0.4, -0.35, 0.45, -0.35, -0.35, 0.3, 0.4],
    sheets: [sheet("quotation", 0, 0.62), sheet("invoice", 1, 0.68), sheet("receipt", 2, 0.76), sheet("dashboard", 3, 0.94, 612 / 390)],
    papers: [
      paper("mess-chat1", 0, 0.302, 1.9, [0.35, 0.95, -1.2, 0.1, -0.3, 0.12], 0.13),
      paper("mess-invoice", 1, 1.318, 1.5, [-0.75, 0.0, 0.2, 0.15, 0.45, -0.2]),
      paper("mess-excel", 2, 0.695, 1.95, [0.55, -2.35, -0.6, -0.2, -0.35, 0.16], 0.04),
      paper("mess-chat2", 3, 0.412, 1.95, [0.35, -0.55, 1.4, 0.1, -0.25, 0.1], 0.13),
      paper("mess-price", 4, 1.229, 1.5, [-0.75, -2.0, -1.6, 0.2, 0.35, 0.18]),
      paper("mess-note", 5, 1.002, 1.35, [-0.3, -2.3, 1.7, -0.2, 0.3, -0.16]),
      paper("mess-voice", -1, 0.305, 1.4, [1.5, 0.45, -3.2, 0.2, -0.3, -0.13], 0.12),
      paper("mess-slip", -1, 1.7, 0.85, [1.6, -0.9, -3.4, -0.3, -0.5, -0.25]),
      paper("mess-invoice", -1, 1.318, 1.1, [-1.7, 0.9, -4.4, 0.3, 0.5, 0.3]),
    ],
    stations: [
      step("quotation", 0), step("invoice", 1), step("stock", 2), step("receipt", 3),
      { page: "dashboard-m", hole: [DX + 1.0 * w, Q + 1.05, -1.2], at: 0, size: 2.5 * w, ratio: 612 / 390, yaw: 0.08, dim: 0.78 },
      { page: "flow-decision-m", parts: "decision-m", hole: buy, at: demand.at[1], size: 2.56 * w, ratio: 640 / 480, yaw: 0.08, dim: 1.08 },
    ],
    views: [[0, 0], ...steps.map((y): [number, number] => [0, y]), [0, Q], [DX, Q], [F, Q], [F, E]],
    reach: [1, path.at[row], ...path.at.slice(row + 1, row + 5), 1, demand.at[0], 1],
    anchors: {
      ask: [1.3 * w, Q + under, 0], asked: [1.3 * w, Q + 1.72, 0],
      first: [month(0)[0], Q - 2.45, 0], peak: [month(10)[0], Q + month(10)[1] + 0.16, 0], last: [month(11)[0], Q + month(11)[1] - 0.16, 0], months: [month(11)[0], Q - 2.45, 0], month10: [month(10)[0], Q - 2.45, 0], month6: [month(6)[0], Q - 2.45, 0], month3: [month(3)[0], Q - 2.45, 0],
      today: [TODAY, Q - 0.4, 0.5], range: [TODAY - 2.2 * w, Q + 1.13, 0.5], sold: [TODAY, Q - 0.62, 0.5],
    },
    beads: RIYADH.map((_, i) => [month(i)[0], Q + month(i)[1], 0.03]),
    veil: { y: Q - 2.28, from: chart.at[0], to: chart.at[1] },
    courses: courses(unit),
    close: { at: [F, E + sealY, 0.45], scale: 0.92 },
    camera: { z: 12, fov: 30 }, focus: 11.6, blur: 0.012, sealScale: 0.98, spot: [0.5, 0.3],
  };
};

/** The phone has a composition of its own, not a smaller desktop: the pages stand upright and hang under the words. */
export const isPhone = (w: number, h: number) => w / h < 0.85;
export const compose = (w: number, h: number): Composition => (isPhone(w, h) ? phone : desktop)(w / h);
