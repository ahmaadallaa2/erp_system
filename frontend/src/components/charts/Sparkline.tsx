import { toneColor } from "./tone";
import "./charts.css";

const W = 104;
const H = 32;
const PAD = 4;

/** The shape of a series beside its figure. Decoration for the eye: the same months are in the chart and its table. */
export function Sparkline({ values, rtl, partialEnd }: { values: string[]; rtl: boolean; /** The last point is not complete. */ partialEnd?: boolean }) {
  if (values.length < 2) return null;
  const numbers = values.map(Number);
  const max = Math.max(...numbers);
  const min = Math.min(...numbers);
  const x = (i: number) => {
    const at = PAD + (i * (W - 2 * PAD)) / (numbers.length - 1);
    return rtl ? W - at : at;
  };
  const y = (v: number) => (max === min ? H / 2 : PAD + ((max - v) * (H - 2 * PAD)) / (max - min));
  const at = numbers.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`);
  const last = numbers.length - 1;
  const color = toneColor("main");
  const line = { fill: "none", stroke: color, strokeWidth: 1.5, strokeLinejoin: "round", strokeLinecap: "round" } as const;
  return (
    <svg className="spark" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      <polyline points={(partialEnd ? at.slice(0, -1) : at).join(" ")} {...line} />
      {partialEnd && <polyline points={at.slice(-2).join(" ")} {...line} strokeDasharray="2 3" />}
      <circle cx={x(last)} cy={y(numbers[last])} r={2.5} fill={partialEnd ? "var(--color-white)" : color} stroke={color} strokeWidth={1.5} />
    </svg>
  );
}
