import { useId } from "react";
import { monotone } from "./curves";
import "./charts.css";

const W = 112;
const H = 36;
const PAD = 4;

/** The shape of a series beside its figure. Decoration for the eye: the same months are in the chart and its table. */
export function Sparkline({ values, rtl, partialEnd }: { values: string[]; rtl: boolean; /** The last point is not complete. */ partialEnd?: boolean }) {
  const id = useId();
  if (values.length < 2) return null;
  const numbers = values.map(Number);
  const max = Math.max(...numbers);
  const min = Math.min(...numbers);
  const last = numbers.length - 1;
  const x = (i: number) => {
    const at = PAD + (i * (W - 2 * PAD)) / last;
    return rtl ? W - at : at;
  };
  const y = (v: number) => (max === min ? H / 2 : PAD + ((max - v) * (H - 2 * PAD)) / (max - min));
  const pieces = monotone(numbers.map((v, i) => [x(i), y(v)] as const)).map((p) => (p ? "M" + p.from + p.curve : ""));
  const whole = pieces.map((p, i) => (i ? p.slice(p.indexOf("C")) : p)).join("");
  return (
    <svg className="spark" width={W} height={H} viewBox={`0 0 ${W} ${H}`} fill="none" aria-hidden="true">
      <linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0" className="spark__from" /><stop offset="1" className="spark__to" /></linearGradient>
      <path d={`${whole}V${H}H${x(0)}Z`} fill={`url(#${id})`} />
      <path className="spark__line" d={(partialEnd ? pieces.slice(0, -1) : pieces).join("")} />
      {partialEnd && <path className="spark__line" d={pieces[last - 1]} strokeDasharray="2 3" />}
      <circle className={partialEnd ? "spark__open" : "spark__end"} cx={x(last)} cy={y(numbers[last])} r={2.75} />
    </svg>
  );
}
