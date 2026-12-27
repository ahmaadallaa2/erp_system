import { lazy, Suspense, type ReactNode } from "react";
import { useI18n } from "../../lib/i18n";
import { compactValue, unitText } from "./format";
import type { ChartView } from "./types";
import "./charts.css";

/** The drawing code comes with the first chart, not with the app. When it cannot be fetched the page points to the table. */
const Plot = lazy(() => import("./Plot").catch(() => ({ default: PlotFailed })));

function PlotFailed() {
  const { t } = useI18n();
  return <p className="viz-wait" role="alert">{t("askpage.chart.failed")}</p>;
}

/** Fetches the drawing code early, so it is there when the figures arrive. */
export const preloadPlot = (): void => void import("./Plot").catch(() => {});

interface Props {
  chart: ChartView;
  rtl: boolean;
  /** What a screen reader says when it meets the drawing. */
  label: string;
  /** Height of the drawing; a chart with lying bars grows with its rows. */
  height?: number;
  /** Shown while the drawing code loads. */
  fallback?: ReactNode;
  /** The card already says what is measured. */
  untitled?: boolean;
}

/** The one place that draws a chart (ADR-0002). Its table is a ChartTable beside it. */
export function Chart({ chart, rtl, label, height, fallback, untitled }: Props) {
  const { t } = useI18n();
  const unit = unitText(chart, t);
  return (
    <figure className={"viz" + (untitled ? " viz--bare" : "")}>
      {!untitled && <figcaption className="viz__title">{chart.yTitle + (unit ? ` (${unit})` : "")}</figcaption>}
      <Suspense fallback={fallback ?? <p className="viz-wait" role="status">{t("ui.loading")}</p>}>
        <Plot chart={chart} rtl={rtl} label={label} height={height} />
      </Suspense>
    </figure>
  );
}

/** The highest and lowest point of each series in words, for people who do not see the drawing. */
export function useSummary(chart: ChartView | null, rtl: boolean): string {
  const { t } = useI18n();
  if (!chart || chart.points.length === 0) return "";
  const name = (i: number) => chart.points[i].full ?? chart.points[i].label;
  const range = t("chart.sum.range", { from: name(0), to: name(chart.points.length - 1) });
  const lines = chart.series.flatMap((s, at) => {
    const known = chart.points.flatMap((p, i) => (p.values[at] === null ? [] : [{ i, v: Number(p.values[at]) }]));
    if (known.length === 0) return [];
    const high = known.reduce((a, b) => (b.v > a.v ? b : a));
    const low = known.reduce((a, b) => (b.v < a.v ? b : a));
    const text = (v: number) => compactValue(v, v, t, rtl);
    return [t("chart.sum.series", { name: s.label, high: text(high.v), highAt: name(high.i), low: text(low.v), lowAt: name(low.i) })];
  });
  return [range, ...lines].join(" ");
}
