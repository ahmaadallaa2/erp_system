/* The shapes of a chart as SVG path text. */

type Point = readonly [x: number, y: number];

const r = (v: number) => Math.round(v * 100) / 100;

/**
 * A smooth curve through the points that never goes above or below them between two months (Fritsch and Carlson), so
 * the line does not claim a value that was not there. One piece per gap; null beside a point without a value.
 */
export function monotone(points: Point[]): ({ from: string; curve: string } | null)[] {
  const known = (i: number) => i >= 0 && i < points.length && !Number.isNaN(points[i][1]);
  const slope = (i: number) => (points[i + 1][1] - points[i][1]) / (points[i + 1][0] - points[i][0]);
  const tangent = (i: number) => {
    const [before, after] = [known(i - 1), known(i + 1)];
    if (!before || !after) return before ? slope(i - 1) : after ? slope(i) : 0;
    const [a, b] = [slope(i - 1), slope(i)];
    if (a * b <= 0) return 0;
    const middle = (a + b) / 2;
    return Math.sign(middle) * Math.min(Math.abs(middle), 3 * Math.abs(a), 3 * Math.abs(b));
  };
  return points.slice(0, -1).map((p, i) => {
    const q = points[i + 1];
    if (!known(i) || !known(i + 1)) return null;
    const third = (q[0] - p[0]) / 3;
    return { from: `${r(p[0])} ${r(p[1])}`, curve: `C${r(p[0] + third)} ${r(p[1] + third * tangent(i))} ${r(q[0] - third)} ${r(q[1] - third * tangent(i + 1))} ${r(q[0])} ${r(q[1])}` };
  });
}

export interface Shape {
  from: number;
  to: number;
  middle: number;
  thick: number;
  lying: boolean;
  /** A part of a pile: only a hairline between it and the next one. */
  square?: boolean;
}

/** A bar from its base to its end; the end is round. */
export function barPath({ from, to, middle, thick, lying, square }: Shape): string {
  const length = Math.abs(to - from);
  if (length < 0.5) return "";
  const way = Math.sign(to - from);
  const c = square ? 1.5 : Math.min(thick / 3, 7, length);
  const [a, b] = [middle - thick / 2, middle + thick / 2];
  const end = square ? to - way * Math.min(1.5, length / 2) : to;
  const p = (along: number, across: number) => (lying ? `${r(along)} ${r(across)}` : `${r(across)} ${r(along)}`);
  return `M${p(from, a)}L${p(end - way * c, a)}Q${p(end, a)} ${p(end, a + c)}L${p(end, b - c)}Q${p(end, b)} ${p(end - way * c, b)}L${p(from, b)}Z`;
}
