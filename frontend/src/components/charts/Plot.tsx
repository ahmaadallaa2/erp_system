import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, LabelList, Line, ReferenceLine, Tooltip, XAxis, YAxis } from "recharts";
import { useI18n } from "../../lib/i18n";
import { niceScale } from "../../lib/format";
import { compactValue, figureText } from "./format";
import { toneColor } from "./tone";
import type { ChartView, Series } from "./types";

/* The Recharts side of Chart, loaded when the first chart is shown. Right to left is set by hand (ADR-0002): the
   category axis is reversed and the value axis stands on the right. The SVG itself stays left to right, so that a text
   anchor means the same in both languages. */

const INK = "var(--color-text)";
const MUTED = "var(--color-text-muted)";
const GRID = "var(--color-border-card)";
const WHITE = "var(--color-white)";
const DANGER = "var(--color-danger)";
const PLOT_HEIGHT = 260;
const VALUE_AXIS = 76;
const LETTER = 7.2; // average width of a 12 px letter
const MAX_VERTICAL = 8; // above this the bars lie down (architecture §7.2)
const MAX_LABELLED = 6;
const MIN_DIRECT = 560; // from this width the series are named at the end of their line, not in a legend

interface TickProps {
  x?: number | string;
  y?: number | string;
  textAnchor?: "start" | "middle" | "end" | "inherit";
  payload?: { value: unknown };
}

const isolate = (s: string) => "\u2068" + s + "\u2069";

/** A category under or beside the axis: cut to the room there is, with the whole text on hover. */
function CategoryTick({ x, y, textAnchor, text, sub, letters, middle }: TickProps & { text: string; sub?: string; letters: number; middle: boolean }) {
  const short = text.length > letters ? text.slice(0, Math.max(1, letters - 1)).trimEnd() + "…" : text;
  return (
    <text x={x} y={y} dy={middle ? "0.35em" : "0.9em"} textAnchor={textAnchor} fontSize={12} fill={MUTED}>
      <title>{text}</title>
      {isolate(short)}
      {sub && <tspan x={x} dy="1.4em">{sub}</tspan>}
    </text>
  );
}

interface EndProps {
  x?: number | string;
  y?: number | string;
  width?: number | string;
  height?: number | string;
  value?: unknown;
}

/** The number at the end of a bar, on one line: outside it, also when the bar goes below zero or to the other side. */
function EndLabel({ x, y, width, height, value, lying, rtl, text }: EndProps & { lying: boolean; rtl: boolean; text: (v: number) => string }) {
  if (typeof value !== "number") return null;
  const [left, top, w, h] = [Number(x), Number(y), Number(width), Number(height)];
  const onLeft = rtl === value >= 0; // which way a lying bar grows
  const at = lying
    ? { x: onLeft ? Math.min(left, left + w) - 6 : Math.max(left, left + w) + 6, y: top + h / 2, dy: "0.35em", textAnchor: onLeft ? ("end" as const) : ("start" as const) }
    : { x: left + w / 2, y: value >= 0 ? Math.min(top, top + h) - 7 : Math.max(top, top + h) + 15, textAnchor: "middle" as const };
  return <text {...at} fontSize={12} fontWeight={500} fill={INK}>{text(value)}</text>;
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.floor(el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

function Key({ series, lines }: { series: Series; lines: boolean }) {
  return <span className={"viz-key" + (lines || series.line ? " viz-key--line" : "")} style={{ "--key": toneColor(series.tone) } as CSSProperties} aria-hidden="true" />;
}

/** Room between names that would stand on each other: each is moved down from the one above. */
function spread(names: { y: number; text: string }[], gap: number, bottom: number) {
  const sorted = [...names].sort((a, b) => a.y - b.y);
  sorted.forEach((n, i) => (n.y = Math.max(n.y, i ? sorted[i - 1].y + gap : n.y)));
  for (let i = sorted.length - 1, floor = bottom; i >= 0; i--, floor -= gap) sorted[i].y = Math.min(sorted[i].y, floor);
  return sorted;
}

export default function Plot({ chart, rtl, label, height: asked }: { chart: ChartView; rtl: boolean; label: string; height?: number }) {
  const { t } = useI18n();
  const [ref, width] = useWidth();
  const { series, points, mark } = chart;
  // Only the drawing uses numbers; every figure that is read is the text the server sent.
  const num = (text: string | null) => (text === null ? null : Number(text));
  const partial = (i: number) => points[i]?.partial === true;
  const anyPartial = points.some((p) => p.partial);
  const data = points.map((p, i) => {
    const row: Record<string, number | null> = { i };
    p.values.forEach((text, s) => {
      row["v" + s] = num(text);
      // The whole months of a line, and the dashed pieces that lead to or from an unfinished one.
      row["whole" + s] = p.partial ? null : num(text);
      row["part" + s] = p.partial || partial(i - 1) || partial(i + 1) ? num(text) : null;
    });
    return row;
  });

  const numbers = points.flatMap((p) => p.values.flatMap((v) => (v === null ? [] : [Number(v)])));
  const parts = series.flatMap((s, i) => (s.line ? [] : [i]));
  const stacked = mark === "stack" ? points.flatMap((p) => [1, -1].map((sign) => parts.reduce((sum, i) => sum + Math.max(0, sign * Number(p.values[i] ?? 0)), 0) * sign || 0)) : [];
  const { min, max, ticks } = niceScale(Math.max(...numbers, ...stacked), Math.min(...numbers, ...stacked));
  const largest = Math.max(Math.abs(min), Math.abs(max));
  const short = (v: number) => compactValue(v, largest, t, rtl);

  const several = series.length > 1;
  const nameRoom = Math.max(...series.map((s) => s.label.length)) * LETTER + 20;
  // Names at the end of the lines need lines that end apart; two that meet are told apart by a legend.
  const lastValues = series.flatMap((_, i) => { const p = [...points].reverse().find((x) => x.values[i] !== null); return p ? [Number(p.values[i])] : []; }).sort((a, b) => a - b);
  const apart = lastValues.every((v, i) => i === 0 || ((v - lastValues[i - 1]) / (max - min)) * (asked ?? PLOT_HEIGHT) > 24);
  const direct = several && mark === "line" && width >= MIN_DIRECT && apart;
  const longest = Math.max(...points.map((p) => p.label.length));
  const slot = (width - VALUE_AXIS - (direct ? nameRoom : 0)) / points.length;
  const lying = mark === "bar" && (points.length > MAX_VERTICAL || longest * LETTER > slot);
  const names = Math.min(Math.max(longest * LETTER + 16, 60), width * 0.38);
  const subs = points.some((p) => p.sub);
  const legend = several && !direct ? 28 : 0;
  const height = lying ? points.length * 34 + 40 : (asked ?? PLOT_HEIGHT) - legend;
  const axisHeight = subs ? 46 : 28;

  const valueAxis = { type: "number", domain: [min, max], ticks, tickFormatter: short, tick: { fontSize: 12, fill: MUTED }, axisLine: false, tickLine: false } as const;
  // Categories by position: two customers may have the same name.
  const tick = (letters: number, middle: boolean) => (p: TickProps) => {
    const point = points[Number(p.payload?.value)];
    return <CategoryTick {...p} text={(point?.label ?? "") + (point?.partial ? "*" : "")} sub={point?.sub} letters={letters} middle={middle} />;
  };
  const categoryAxis = { type: "category", dataKey: "i", axisLine: false, tickLine: false } as const;
  const side = rtl ? "right" : "left";
  const base = { stroke: MUTED, strokeWidth: 1 };

  const tooltip = (
    <Tooltip
      isAnimationActive={false}
      cursor={mark === "line" ? { stroke: MUTED, strokeWidth: 1 } : { fill: "var(--color-page)" }}
      content={({ active, payload }) => {
        const row = payload?.[0]?.payload as (typeof data)[number] | undefined;
        const p = row && points[Number(row.i)];
        if (!active || !p) return null;
        const text = (v: string | null) => <bdi>{v === null ? t("ui.blank") : figureText({ value: v, format: chart.format, unit: chart.unit }, t)}</bdi>;
        return (
          <div className={"viz-tip" + (several ? " viz-tip--rows" : "")} dir={rtl ? "rtl" : "ltr"}>
            <p className="viz-tip__label" dir="auto">{p.full ?? p.label}</p>
            {several ? (
              series.map((s, i) => (
                <p className="viz-tip__row" key={s.label}><Key series={s} lines={mark === "line"} />{s.label}<b>{text(p.values[i])}</b></p>
              ))
            ) : (
              <p className="viz-tip__value">{text(p.values[0])}</p>
            )}
          </div>
        );
      }}
    />
  );

  const common = { width, height, data, accessibilityLayer: true, "aria-label": label, style: { direction: "ltr" as const } };
  const room = lying ? 74 : 8; // for the number at the end of a lying bar
  const margin = { top: lying ? 4 : 24, bottom: 4, left: rtl ? room : 8, right: rtl ? 8 : room };
  const lineMargin = { ...margin, top: several || asked ? 12 : 24, left: rtl && direct ? nameRoom : 12, right: !rtl && direct ? nameRoom : 12 };

  /** A line with its dots; the pieces of unfinished months are drawn again under it, dashed. */
  const lineOf = (s: Series, i: number) => {
    const color = toneColor(s.tone);
    const quiet = several && s.tone !== "main"; // the comparison has no dots, so the lines differ without colour too
    const shared = { type: "linear", stroke: color, strokeWidth: 2, isAnimationActive: false } as const;
    const dot = (p: { cx?: number; cy?: number; value?: unknown; payload?: { i?: number | null } }) => {
      const at = Number(p.payload?.i);
      const v = points[at]?.values[i];
      if (p.cx === undefined || p.cy === undefined || p.cx === null || p.cy === null || v === null || v === undefined) return <g key={at} />;
      const ink = chart.signed && Number(v) < 0 ? DANGER : color;
      return <circle key={at} cx={p.cx} cy={p.cy} r={4} fill={partial(at) ? WHITE : ink} stroke={partial(at) ? ink : WHITE} strokeWidth={2} />;
    };
    const dots = points.length > 24 || quiet ? false : anyPartial || chart.signed ? dot : { r: 4, fill: color, stroke: WHITE, strokeWidth: 2 };
    const activeDot = { r: 5, fill: color, stroke: WHITE, strokeWidth: 2 };
    if (!anyPartial) return [<Line key={"l" + i} {...shared} dataKey={"v" + i} dot={dots} activeDot={activeDot} />];
    return [
      <Line key={"p" + i} {...shared} dataKey={"part" + i} strokeDasharray="3 4" dot={dots} activeDot={activeDot} />,
      <Line key={"w" + i} {...shared} dataKey={"whole" + i} dot={dots} activeDot={false} />,
    ];
  };

  /* The name of each line at its last point. The place is worked out from the scale, so that names never overlap. */
  const plotHeight = height - lineMargin.top - lineMargin.bottom - axisHeight;
  const ends = direct
    ? spread(
        series.flatMap((s, i) => {
          const last = [...points].reverse().find((p) => p.values[i] !== null);
          return last ? [{ text: s.label, y: lineMargin.top + ((max - Number(last.values[i])) / (max - min)) * plotHeight }] : [];
        }),
        17,
        lineMargin.top + plotHeight
      )
    : [];

  return (
    <div ref={ref} className={"viz-plot" + (lying ? " viz-plot--lying" : "")} style={{ minBlockSize: Math.min(height + legend, 560) }} tabIndex={height > 560 ? 0 : undefined}>
      {width > 0 && legend > 0 && (
        <ul className="viz-legend" style={{ minBlockSize: legend }}>
          {series.map((s) => <li key={s.label}><Key series={s} lines={mark === "line"} />{s.label}</li>)}
        </ul>
      )}
      {width > 0 &&
        (mark === "line" ? (
          <ComposedChart {...common} margin={lineMargin}>
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis {...categoryAxis} scale="point" reversed={rtl} tick={tick(Math.max(7, Math.floor(slot / LETTER)), false)} interval="preserveStartEnd" minTickGap={longest * LETTER} height={axisHeight} padding={{ left: 12, right: 12 }} />
            <YAxis {...valueAxis} orientation={side} width={VALUE_AXIS} />
            <ReferenceLine y={0} {...base} />
            {tooltip}
            {/* The main series last, so it lies on top. */}
            {series.map((s, i) => [s, i] as const).reverse().flatMap(([s, i]) => lineOf(s, i))}
            {ends.map((e) => (
              <text key={e.text} x={rtl ? nameRoom - 6 : width - nameRoom + 6} y={e.y} dy="0.35em" textAnchor={rtl ? "end" : "start"} fontSize={12} fontWeight={500} fill={INK}>{e.text}</text>
            ))}
          </ComposedChart>
        ) : mark === "stack" ? (
          <ComposedChart {...common} margin={{ ...margin, top: 12 }} stackOffset="sign">
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis {...categoryAxis} reversed={rtl} tick={tick(Math.max(7, Math.floor(slot / LETTER)), false)} interval="preserveStartEnd" minTickGap={Math.max(0, longest * LETTER - slot / 2)} height={axisHeight} />
            <YAxis {...valueAxis} orientation={side} width={VALUE_AXIS} />
            <ReferenceLine y={0} {...base} />
            {tooltip}
            {series.map((s, i) => !s.line && <Bar key={s.label} dataKey={"v" + i} stackId="parts" fill={toneColor(s.tone)} stroke={WHITE} strokeWidth={1} maxBarSize={36} isAnimationActive={false} />)}
            {series.flatMap((s, i) => (s.line ? lineOf(s, i) : []))}
          </ComposedChart>
        ) : (
          <BarChart {...common} layout={lying ? "vertical" : "horizontal"} margin={margin}>
            <CartesianGrid vertical={lying} horizontal={!lying} stroke={GRID} />
            {lying ? (
              <>
                <YAxis {...categoryAxis} orientation={side} width={names} interval={0} tick={tick(Math.floor((names - 12) / LETTER), true)} />
                <XAxis {...valueAxis} reversed={rtl} height={28} tickCount={width < 420 ? 3 : 5} interval="preserveStartEnd" minTickGap={12} />
                <ReferenceLine x={0} {...base} />
              </>
            ) : (
              <>
                <XAxis {...categoryAxis} reversed={rtl} interval={0} height={axisHeight} tick={tick(Math.floor(slot / LETTER), false)} />
                <YAxis {...valueAxis} orientation={side} width={VALUE_AXIS} />
                <ReferenceLine y={0} {...base} />
              </>
            )}
            {tooltip}
            <Bar dataKey="v0" fill={toneColor(series[0]?.tone ?? "main")} maxBarSize={lying ? 20 : 48} radius={lying ? [0, 4, 4, 0] : [4, 4, 0, 0]} isAnimationActive={false}>
              {chart.answer !== undefined && points.map((_, i) => <Cell key={i} fill={i === chart.answer ? "var(--color-mark-gold)" : toneColor(series[0]?.tone ?? "main")} />)}
              {(lying || points.length <= MAX_LABELLED) && (
                <LabelList dataKey="v0" content={(p) => <EndLabel {...(p as EndProps)} lying={lying} rtl={rtl} text={short} />} />
              )}
            </Bar>
          </BarChart>
        ))}
    </div>
  );
}
