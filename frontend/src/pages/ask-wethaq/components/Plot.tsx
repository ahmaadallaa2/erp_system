import { useEffect, useRef, useState } from "react";
import { Bar, BarChart, CartesianGrid, LabelList, Line, LineChart, ReferenceLine, Tooltip, XAxis, YAxis } from "recharts";
import { useI18n } from "../../../lib/i18n";
import { niceScale } from "../../../lib/format";
import { compactValue, figureText } from "../format";
import type { ChartView } from "../types";

/* The Recharts side of VizRenderer, loaded when the first chart is shown. Right to left is set by hand (ADR-0002): the
   category axis is reversed and the value axis stands on the right. The SVG itself stays left to right, so that a text
   anchor means the same in both languages. */

const INK = "var(--color-text)";
const MUTED = "var(--color-text-muted)";
const GRID = "var(--color-border-card)";
const PLOT_HEIGHT = 260;
const VALUE_AXIS = 76;
const LETTER = 7.2; // average width of a 12 px letter
const MAX_VERTICAL = 8; // above this the bars lie down (architecture §7.2)
const MAX_LABELLED = 6;

interface TickProps {
  x?: number | string;
  y?: number | string;
  textAnchor?: "start" | "middle" | "end" | "inherit";
  payload?: { value: unknown };
}

/** A category under or beside the axis: cut to the room there is, with the whole text on hover. */
function CategoryTick({ x, y, textAnchor, payload, letters, middle }: TickProps & { letters: number; middle: boolean }) {
  const text = String(payload?.value ?? "");
  const short = text.length > letters ? text.slice(0, Math.max(1, letters - 1)).trimEnd() + "…" : text;
  return (
    <text x={x} y={y} dy={middle ? "0.35em" : "0.9em"} textAnchor={textAnchor} fontSize={12} fill={MUTED}>
      <title>{text}</title>
      {"\u2068" + short + "\u2069"}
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

export default function Plot({ chart, rtl, label }: { chart: ChartView; rtl: boolean; label: string }) {
  const { t } = useI18n();
  const [ref, width] = useWidth();
  // Only the drawing uses numbers; every figure that is read is the text the server sent.
  const data = chart.points.map((p, i) => ({ i, label: p.label, text: p.value, value: p.value === null ? null : Number(p.value) }));
  const values = data.flatMap((d) => (d.value === null ? [] : [d.value]));
  const { min, max, ticks } = niceScale(Math.max(...values), Math.min(...values));
  const largest = Math.max(Math.abs(min), Math.abs(max));
  const short = (v: number) => compactValue(v, largest, t, rtl);

  const longest = Math.max(...data.map((d) => d.label.length));
  const slot = (width - VALUE_AXIS) / data.length;
  const lying = chart.mark === "bar" && (data.length > MAX_VERTICAL || longest * LETTER > slot);
  const names = Math.min(Math.max(longest * LETTER + 16, 60), width * 0.38);
  const height = lying ? data.length * 34 + 40 : PLOT_HEIGHT;

  const valueAxis = { type: "number", domain: [min, max], ticks, tickFormatter: short, tick: { fontSize: 12, fill: MUTED }, axisLine: false, tickLine: false } as const;
  // Categories by position: two customers may have the same name.
  const nameOf = (i: unknown) => data[Number(i)]?.label ?? "";
  const tick = (letters: number, middle: boolean) => (p: TickProps) => <CategoryTick {...p} payload={{ value: nameOf(p.payload?.value) }} letters={letters} middle={middle} />;
  const categoryAxis = { type: "category", dataKey: "i", axisLine: false, tickLine: false } as const;
  const side = rtl ? "right" : "left";
  const base = { stroke: MUTED, strokeWidth: 1 };

  const tooltip = (
    <Tooltip
      isAnimationActive={false}
      cursor={chart.mark === "line" ? { stroke: MUTED, strokeWidth: 1 } : { fill: "var(--color-page)" }}
      content={({ active, payload }) => {
        const d = payload?.[0]?.payload as (typeof data)[number] | undefined;
        if (!active || !d) return null;
        return (
          <div className="viz-tip" dir={rtl ? "rtl" : "ltr"}>
            <p className="viz-tip__label" dir="auto">{d.label}</p>
            <p className="viz-tip__value"><bdi>{d.text === null ? t("ui.blank") : figureText({ value: d.text, format: chart.format, unit: chart.unit }, t)}</bdi></p>
          </div>
        );
      }}
    />
  );

  const common = { width, height, data, accessibilityLayer: true, "aria-label": label, style: { direction: "ltr" as const } };
  const room = lying ? 74 : 8; // for the number at the end of a lying bar
  const margin = { top: lying ? 4 : 24, bottom: 4, left: rtl ? room : 8, right: rtl ? 8 : room };

  return (
    <div ref={ref} className={"viz-plot" + (lying ? " viz-plot--lying" : "")} style={{ minBlockSize: Math.min(height, 560) }} tabIndex={height > 560 ? 0 : undefined}>
      {width > 0 &&
        (chart.mark === "line" ? (
          <LineChart {...common} margin={{ ...margin, left: 12, right: 12 }}>
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis {...categoryAxis} reversed={rtl} tick={tick(Math.max(7, Math.floor(slot / LETTER)), false)} interval="preserveStartEnd" minTickGap={longest * LETTER} height={28} padding={{ left: 12, right: 12 }} />
            <YAxis {...valueAxis} orientation={side} width={VALUE_AXIS} />
            <ReferenceLine y={0} {...base} />
            {tooltip}
            <Line dataKey="value" type="linear" stroke="var(--color-green)" strokeWidth={2} dot={data.length <= 24 ? { r: 4, fill: "var(--color-green)", stroke: "var(--color-white)", strokeWidth: 2 } : false} activeDot={{ r: 5, stroke: "var(--color-white)", strokeWidth: 2 }} isAnimationActive={false} />
          </LineChart>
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
                <XAxis {...categoryAxis} reversed={rtl} interval={0} height={28} tick={tick(Math.floor(slot / LETTER), false)} />
                <YAxis {...valueAxis} orientation={side} width={VALUE_AXIS} />
                <ReferenceLine y={0} {...base} />
              </>
            )}
            {tooltip}
            <Bar dataKey="value" fill="var(--color-green)" maxBarSize={lying ? 20 : 48} radius={lying ? [0, 4, 4, 0] : [4, 4, 0, 0]} isAnimationActive={false}>
              {(lying || data.length <= MAX_LABELLED) && (
                <LabelList dataKey="value" content={(p) => <EndLabel {...(p as EndProps)} lying={lying} rtl={rtl} text={short} />} />
              )}
            </Bar>
          </BarChart>
        ))}
    </div>
  );
}
