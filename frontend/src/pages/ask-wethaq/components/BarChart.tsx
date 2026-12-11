import { useI18n } from "../../../lib/i18n";
import type { BarPoint } from "../types";
import { formatCompact, formatNumber } from "../format";

/* Bar chart of an answer (frame B). Plot 130px high; the highest bar reaches 124px, as in the design.
   Gridlines sit at 100%, 60% and 20% of the plot. The first point is at the reading start (right in Arabic). */
const PLOT_HEIGHT = 130;
const TOP_BAR = 124;
const GRIDLINES = [1, 0.6, 0.2];

export function BarChart({ points, label, unit = "" }: { points: BarPoint[]; label: string; unit?: string }) {
  const { t, lang } = useI18n();
  const words = lang === "ar" ? { b: t("unit.b"), m: t("unit.m"), k: t("unit.k") } : undefined;
  const max = Math.max(...points.map((p) => p.value), 0);
  const scaleMax = max > 0 ? (max * PLOT_HEIGHT) / TOP_BAR : 1;
  const height = (v: number) => Math.max(0, (v / scaleMax) * PLOT_HEIGHT);

  return (
    <div
      className="bar-chart"
      role="img"
      aria-label={label + ". " + points.map((p) => p.label + ": " + formatNumber(p.value, "currency") + (unit ? " " + unit : "")).join("، ")}
    >
      <div className="bar-chart__plot">
        {GRIDLINES.map((g) => (
          <span key={g} className="bar-chart__grid" style={{ insetBlockEnd: g * PLOT_HEIGHT - 1 + "px" }} aria-hidden="true" />
        ))}
        <span className="bar-chart__base" aria-hidden="true" />
        {points.map((p) => (
          <div className="bar-chart__slot" key={p.label} title={`${p.label}: ${formatNumber(p.value, "currency")}${unit ? " " + unit : ""}`}>
            {p.highlight && (
              <span className="bar-chart__value num" style={{ insetBlockEnd: height(p.value) + 6 + "px" }}>
                {formatCompact(p.value, max, words)}
              </span>
            )}
            <span
              className={"bar-chart__bar" + (p.highlight ? " bar-chart__bar--on" : "")}
              style={{ blockSize: height(p.value) + "px" }}
            />
          </div>
        ))}
      </div>
      <div className="bar-chart__labels">
        {points.map((p) => (
          <span key={p.label} className={"bar-chart__label" + (p.highlight ? " bar-chart__label--on" : "")}>
            {p.label}
          </span>
        ))}
      </div>
    </div>
  );
}
