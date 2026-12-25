import { lazy, Suspense, useLayoutEffect, useRef } from "react";
import { useI18n } from "../../../lib/i18n";
import iconArrowDownRed from "../assets/icon-arrowdown-red.svg";
import iconArrowUp from "../assets/icon-arrowup.svg";
import { formatValue, unitText } from "../format";
import type { AnswerView, Delta, Kpi } from "../types";
import { DataTable } from "./DataTable";

/** Recharts comes with the first chart, not with the app. When it cannot be fetched the page points to the table. */
const Plot = lazy(() => import("./Plot").catch(() => ({ default: PlotFailed })));

function PlotFailed() {
  const { t } = useI18n();
  return <p className="viz-wait" role="alert">{t("askpage.chart.failed")}</p>;
}

/** Change against another period, as the server worked it out. The arrow stays on the left in both languages, as in the design. */
function DeltaPill({ delta }: { delta: Delta }) {
  const { t } = useI18n();
  const down = delta.pct.trim().startsWith("-");
  const size = delta.pct.trim().replace(/^[-+]/, "");
  const flat = /^0*(\.0*)?$/.test(size);
  // Green when the change is good news, red when it is bad news, grey when it is neither.
  const tone = flat || delta.polarity === "neutral" ? "flat" : !down === (delta.polarity === "up-good") ? "good" : "bad";
  /* The green asset points up and the red one is drawn pointing up too; a fall turns them. */
  const arrow =
    tone === "flat" ? (
      <span className="delta-pill__dash" aria-hidden="true">{flat ? "—" : down ? "↓" : "↑"}</span>
    ) : (
      <img src={tone === "good" ? iconArrowUp : iconArrowDownRed} width={14} height={14} alt="" className={down ? "delta-pill__turn" : undefined} />
    );
  return (
    <p className={"delta-pill" + (tone === "bad" ? " delta-pill--down" : tone === "flat" ? " delta-pill--flat" : "")} dir="ltr">
      <span className="sr-only">{t(flat ? "trend.flat" : down ? "trend.down" : "trend.up")}</span>
      {arrow}
      <span dir="auto">
        <span className="num">{formatValue(size, "percent")}</span> {delta.label}
      </span>
    </p>
  );
}

/** The main number shrinks from 40 to 32 to 28px to fit its column; it is never cut or shortened (frame N). */
const VALUE_SIZES: [number, number][] = [[40, 56], [32, 44], [28, 40]];

function MainValue({ text, unit }: { text: string; unit: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      el.style.whiteSpace = "nowrap";
      for (const [size, line] of VALUE_SIZES) {
        el.style.fontSize = size + "px";
        el.style.lineHeight = line + "px";
        if (el.scrollWidth <= el.clientWidth) return;
      }
      el.style.whiteSpace = "normal"; // still too wide at 28px: wrap rather than cut
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text]);
  return (
    <p className="answer-kpis__value" ref={ref}>
      <span className="num">{text}</span>
      {unit && <span className="cur">{unit}</span>}
    </p>
  );
}

/** The figures of an answer: the first is the main one, the others stand beside it. */
export function KpiBlock({ kpis }: { kpis: Kpi[] }) {
  const { t } = useI18n();
  const [main, ...rest] = kpis;
  if (!main) return null;
  return (
    <div className="answer-kpis">
      <div className="answer-kpis__main">
        <p className="answer-stat__label">{main.label}</p>
        <MainValue text={formatValue(main.value, main.format)} unit={unitText(main, t)} />
        {main.delta && <DeltaPill delta={main.delta} />}
      </div>
      {rest.length > 0 && (
        <>
          <span className="answer-kpis__divider" aria-hidden="true" />
          <div className="answer-stats">
            {rest.map((k) => (
              <div className="answer-stat" key={k.label}>
                <p className="answer-stat__label">{k.label}</p>
                <p className="answer-stat__value">
                  <span className="num">{formatValue(k.value, k.format)}</span>
                  {unitText(k, t) && <span className="cur">{unitText(k, t)}</span>}
                </p>
                {k.delta && <DeltaPill delta={k.delta} />}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * The one place that draws an answer (ADR-0002): bars, a line or the table, by the mark the server chose. The figures
 * (`KpiBlock`) stand above it, and every mark has its data as a table (FR-20).
 */
export function VizRenderer({ answer, view, rtl }: { answer: AnswerView; view: "chart" | "table"; rtl: boolean }) {
  const { t } = useI18n();
  const chart = answer.chart;
  if (chart && view === "chart") {
    const unit = unitText(chart, t);
    return (
      <figure className="viz">
        <figcaption className="viz__title">{chart.yTitle + (unit ? ` (${unit})` : "")}</figcaption>
        <Suspense fallback={<p className="viz-wait" role="status">{t("ui.loading")}</p>}>
          <Plot chart={chart} rtl={rtl} label={t("askpage.chart.aria", { title: answer.title })} />
        </Suspense>
      </figure>
    );
  }
  const table = <DataTable table={answer.table} caption={answer.title} />;
  if (answer.figuresOnly)
    return (
      <details className="viz-data">
        <summary>{t("askpage.chart.data")}</summary>
        {table}
      </details>
    );
  return table;
}
