import { useLayoutEffect, useRef } from "react";
import { useI18n } from "../../../lib/i18n";
import { Chart } from "../../../components/charts/Chart";
import { ChartTable } from "../../../components/charts/ChartTable";
import { DeltaPill } from "../../../components/charts/DeltaPill";
import { formatValue, unitText } from "../../../components/charts/format";
import type { AnswerView, Kpi } from "../types";

/** The main number shrinks from 52 to 28px to fit its column; it is never cut or shortened (frame N). */
const VALUE_SIZES: [number, number][] = [[52, 68], [40, 56], [32, 44], [28, 40]];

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

type First = NonNullable<AnswerView["first"]>;

/** Figures beside the main one, after the first of the ranking when that is not the main one. */
function Stats({ kpis, first }: { kpis: Kpi[]; first?: First }) {
  const { t } = useI18n();
  if (kpis.length === 0 && !first) return null;
  return (
    <div className="answer-stats">
      {first && (
        <div className="answer-stat">
          <p className="answer-stat__label">{t("askpage.first", { kind: first.kind, n: first.of })}</p>
          <p className="answer-stat__name" dir="auto">{first.name}</p>
          <p className="answer-stat__value"><span className="num">{formatValue(first.value, first.format)}</span>{unitText(first, t) && <span className="cur">{unitText(first, t)}</span>}</p>
        </div>
      )}
      {kpis.map((k) => (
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
  );
}

/** A question for "who" or "the most": the first name and its figure are the answer, and the totals stand beside them. */
export function FirstBlock({ first, kpis }: { first: First; kpis: Kpi[] }) {
  const { t } = useI18n();
  return (
    <div className="answer-kpis">
      <div className="answer-kpis__main">
        <p className="answer-stat__label">{t("askpage.first", { kind: first.kind, n: first.of })}</p>
        <p className="answer-lead__name" dir="auto">{first.name}</p>
        <MainValue text={formatValue(first.value, first.format)} unit={unitText(first, t)} />
      </div>
      <Stats kpis={kpis} />
    </div>
  );
}

/** The figures of an answer: the first is the main one, the others stand beside it. */
export function KpiBlock({ kpis, first }: { kpis: Kpi[]; first?: First }) {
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
      <Stats kpis={rest} first={first} />
    </div>
  );
}

/**
 * Draws an answer with the shared charts (ADR-0002): bars, a line or the table, by the mark the server chose. The figures
 * (`KpiBlock`) stand above it, and every mark has its data as a table (FR-20).
 */
export function VizRenderer({ answer, view, rtl }: { answer: AnswerView; view: "chart" | "table"; rtl: boolean }) {
  const { t } = useI18n();
  const chart = answer.chart;
  if (chart && view === "chart") return <Chart chart={chart} rtl={rtl} label={t("askpage.chart.aria", { title: answer.title })} />;
  const table = <ChartTable table={answer.table} caption={answer.title} />;
  if (answer.figuresOnly)
    return (
      <details className="viz-data">
        <summary>{t("askpage.chart.data")}</summary>
        {table}
      </details>
    );
  return table;
}
