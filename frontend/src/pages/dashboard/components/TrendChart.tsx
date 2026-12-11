import { useState, type PointerEvent } from "react";
import { useI18n } from "../../../lib/i18n";
import type { Metrics } from "../lib/types";
import { compactText, moneyText, niceScale, pctText } from "../../../lib/format";
import { CardHead } from "./CardHead";

/** Monotone cubic path through the points, so the line never overshoots between months. */
function monotone(p: number[][]): string {
  const n = p.length;
  if (n === 0) return "";
  if (n === 1) return "M" + p[0][0] + " " + p[0][1];
  if (n === 2) return "M" + p[0][0] + " " + p[0][1] + " L" + p[1][0] + " " + p[1][1];
  const dx: number[] = [], s: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = p[i + 1][0] - p[i][0];
    s[i] = (p[i + 1][1] - p[i][1]) / (dx[i] || 1);
  }
  const tg: number[] = new Array<number>(n).fill(0);
  tg[0] = s[0];
  tg[n - 1] = s[n - 2];
  for (let i = 1; i < n - 1; i++) tg[i] = s[i - 1] * s[i] <= 0 ? 0 : (s[i - 1] + s[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (s[i] === 0) {
      tg[i] = 0;
      tg[i + 1] = 0;
    } else {
      const a = tg[i] / s[i], b = tg[i + 1] / s[i], h = a * a + b * b;
      if (h > 9) {
        const k = 3 / Math.sqrt(h);
        tg[i] = k * a * s[i];
        tg[i + 1] = k * b * s[i];
      }
    }
  }
  let d = "M" + p[0][0].toFixed(2) + " " + p[0][1].toFixed(2);
  for (let i = 0; i < n - 1; i++) {
    d +=
      " C" + (p[i][0] + dx[i] / 3).toFixed(2) + " " + (p[i][1] + (tg[i] * dx[i]) / 3).toFixed(2) + " " +
      (p[i + 1][0] - dx[i] / 3).toFixed(2) + " " + (p[i + 1][1] - (tg[i + 1] * dx[i]) / 3).toFixed(2) + " " +
      p[i + 1][0].toFixed(2) + " " + p[i + 1][1].toFixed(2);
  }
  return d;
}

const LC = { W: 720, H: 270, l: 8, r: 70, t: 16, b: 34, inner: 22 };

export function TrendChart({ metrics: m }: { metrics: Metrics }) {
  const { t, lang } = useI18n();
  const [hoverRaw, setHover] = useState<number | null>(null);
  const rows = m.rows;
  const n = rows.length;

  const all = rows.map((r) => r.net).concat(rows.map((r) => r.priorNet));
  const sc = niceScale(Math.max(...all), Math.min(...all), 4);
  const plotW = LC.W - LC.l - LC.r, plotH = LC.H - LC.t - LC.b;
  const x = (i: number): number => {
    if (n === 1) return LC.l + plotW / 2;
    const step = lang === "ar" ? n - 1 - i : i; // first month sits at the reading start
    return LC.l + LC.inner + (step / (n - 1)) * (plotW - LC.inner * 2);
  };
  const y = (v: number): number => LC.t + (1 - (v - sc.min) / (sc.max - sc.min || 1)) * plotH;

  const hover = hoverRaw !== null && hoverRaw < n ? hoverRaw : null;
  const hasPartial = rows[n - 1].partial && n > 1;
  const fullEnd = hasPartial ? n - 2 : n - 1;
  const byX = rows.map((_, i) => i).sort((a, b) => x(a) - x(b));
  const mainPts = byX.filter((i) => i <= fullEnd).map((i) => [x(i), y(rows[i].net)]);
  const priorPts = byX.map((i) => [x(i), y(rows[i].priorNet)]);
  const hasLoss = rows.some((r) => r.net < 0);

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const svg = e.currentTarget.querySelector("svg");
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * LC.W;
    let best = 0, bd = Infinity;
    for (let i = 0; i < n; i++) {
      const d = Math.abs(x(i) - px);
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    setHover(best);
  };

  const legend = (
    <ul className="legend">
      <li><span className="legend-line" />{t("trend.thisYear")}</li>
      <li><span className="legend-line legend-line--dash" />{t("trend.lastYear")}</li>
      {hasLoss && <li><span className="legend-dot" />{t("trend.loss")}</li>}
    </ul>
  );

  const hr = hover !== null ? rows[hover] : null;
  const delta = hr && hr.priorNet ? ((hr.net - hr.priorNet) / Math.abs(hr.priorNet)) * 100 : 0;

  return (
    <section className="card" id="trend">
      <CardHead icon="line" title={t("trend.title")} subtitle={t("trend.subtitle")} action={legend} />
      <div className="lchart" onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${LC.W} ${LC.H}`} role="img" aria-label={t("trend.aria")}>
          {sc.ticks.map((tk) => (
            <g key={tk}>
              <line className={"l-grid" + (tk === 0 ? " l-grid--zero" : "")} x1={LC.l} x2={LC.W - LC.r} y1={y(tk)} y2={y(tk)} />
              <text className="l-text" x={LC.W - 4} y={y(tk) + 4} textAnchor="end">{compactText(tk, t)}</text>
            </g>
          ))}
          {hover !== null && <line className="l-guide" x1={x(hover)} x2={x(hover)} y1={LC.t} y2={LC.t + plotH} />}
          <path className="l-prior" d={monotone(priorPts)} />
          <path className="l-main" d={monotone(mainPts)} />
          {hasPartial && <line className="l-partial" x1={x(n - 2)} y1={y(rows[n - 2].net)} x2={x(n - 1)} y2={y(rows[n - 1].net)} />}
          {rows.map((r, i) => (
            <circle
              key={"pt" + r.m}
              className={r.partial ? "l-pt l-pt--partial" : r.net < 0 ? "l-pt--loss" : "l-pt"}
              cx={x(i)}
              cy={y(r.net)}
              r={hover === i ? 7 : 5}
            />
          ))}
          {hover !== null && (
            <circle className={"l-ring" + (rows[hover].net < 0 ? " l-ring--loss" : "")} cx={x(hover)} cy={y(rows[hover].net)} r={9} />
          )}
          {rows.map((r, i) => (
            <text
              key={"lb" + r.m}
              className={"l-text" + (hover === i ? " l-text--on" : "")}
              x={x(i)}
              y={LC.H - LC.b + 22}
              textAnchor="middle"
            >
              {t(r.key) + (r.partial ? "*" : "")}
            </text>
          ))}
        </svg>
        {hr && hover !== null && (
          <div
            className="lchart__tip"
            style={{ left: `clamp(0px, calc(${((x(hover) / LC.W) * 100).toFixed(2)}% - 110px), calc(100% - 220px))` }}
          >
            <div className="tip">
              <div className="tip__title">
                <span>{t(hr.key)}</span>
                {hr.partial && <span>{t("trend.partial")}</span>}
              </div>
              <div className="tip__row">
                <span>{hr.net < 0 ? t("pnl.netLoss") : t("pnl.netProfit")}</span>
                <b className="num">{moneyText(hr.net)}</b>
              </div>
              <div className="tip__row">
                <span>{t("trend.lastYear")}</span>
                <b className="num">{moneyText(hr.priorNet)}</b>
              </div>
              <div className="tip__row tip__row--total">
                <span>{t("trend.change")}</span>
                <b className="num">{pctText(delta)}</b>
              </div>
            </div>
          </div>
        )}
      </div>
      {hasPartial && <p className="section-footnote">{t("trend.partialNote")}</p>}
    </section>
  );
}
