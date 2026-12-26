import { useState } from "react";
import { useI18n } from "../../../lib/i18n";
import { leadsWithFirst } from "../mapper";
import type { AnswerView } from "../types";
import { AnswerFactsList } from "./AnswerFactsList";
import { FirstBlock, KpiBlock, VizRenderer } from "./VizRenderer";

type View = "chart" | "table";

function ViewToggle({ value, onChange }: { value: View; onChange: (v: View) => void }) {
  const { t } = useI18n();
  return (
    <div className="view-toggle" role="group" aria-label={t("askpage.view.label")}>
      {(["chart", "table"] as const).map((v) => (
        <button key={v} type="button" className="view-toggle__opt" aria-pressed={value === v} onClick={() => onChange(v)}>
          {t(`askpage.view.${v}`)}
        </button>
      ))}
    </div>
  );
}

/**
 * One answer. On ink, as the first figure of the dashboard: what was asked, the figure or the name that answers it, and
 * the sentence. Under it what the figure is, then the chart or its table. The gold bar is the gold name above it.
 */
export function AnswerCard({ answer, question, rtl }: { answer: AnswerView; question: string; rtl: boolean }) {
  const [view, setView] = useState<View>("chart");
  const { first, kpis } = answer;
  return (
    <section className="answer-card" aria-label={answer.title}>
      <header className="answer-lead">
        <h2 className="answer-lead__title" dir="auto">{answer.title}</h2>
        {first && leadsWithFirst(answer, question) ? <FirstBlock first={first} kpis={kpis} /> : <KpiBlock kpis={kpis} first={first} />}
        {answer.explanation && <p className={"answer-lead__text" + (first || kpis.length ? "" : " answer-lead__text--alone")}>{answer.explanation}</p>}
      </header>
      <div className="answer-body">
        <div className="answer-body__head">
          <AnswerFactsList facts={answer.facts} />
          {answer.chart && <ViewToggle value={view} onChange={setView} />}
        </div>
        <VizRenderer answer={answer} view={view} rtl={rtl} />
      </div>
    </section>
  );
}
