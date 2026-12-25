import { useState } from "react";
import { useI18n } from "../../../lib/i18n";
import type { AnswerView } from "../types";
import { AnswerFactsList } from "./AnswerFactsList";
import { KpiBlock, VizRenderer } from "./VizRenderer";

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

/** One answer: its title, what the number is, the figures, the explanation, then the chart or its table. */
export function AnswerCard({ answer, rtl }: { answer: AnswerView; rtl: boolean }) {
  const [view, setView] = useState<View>("chart");
  return (
    <section className="answer-card" aria-label={answer.title}>
      <header className="answer-card__head">
        <h2 className="answer-card__title" dir="auto">{answer.title}</h2>
        {answer.chart && <ViewToggle value={view} onChange={setView} />}
      </header>
      <AnswerFactsList facts={answer.facts} />
      <KpiBlock kpis={answer.kpis} />
      {answer.explanation && <p className="answer-card__text">{answer.explanation}</p>}
      <VizRenderer answer={answer} view={view} rtl={rtl} />
    </section>
  );
}
