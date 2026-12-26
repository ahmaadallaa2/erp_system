import { useState } from "react";
import { LangScope, useI18n } from "../../../lib/i18n";
import type { TFn } from "../../../lib/types";
import iconChevDown from "../../../components/assets/icon-chevdown.svg";
import { formatValue, unitText } from "../../../components/charts/format";
import { leadsWithFirst } from "../mapper";
import type { AnswerView, Turn } from "../types";
import { Answer } from "./Answer";

function summaryOf(a: AnswerView, question: string, t: TFn) {
  if (a.empty) return t("askpage.empty.short");
  if (a.first && leadsWithFirst(a, question)) return <span dir="auto">{a.first.name}</span>;
  const main = a.kpis[0];
  if (!main) return t("askpage.rows", { n: a.table.rows.length });
  const unit = unitText(main, t);
  return (
    <>
      <span className="num">{formatValue(main.value, main.format)}</span>
      {unit && <span className="cur">{unit}</span>}
    </>
  );
}

/** Earlier answers in this conversation, collapsed to one line each; a row opens its full answer. */
export function EarlierAnswers({ turns, onRetry }: { turns: Turn[]; onRetry: (turn: Turn) => void }) {
  const { t, lang } = useI18n();
  const [open, setOpen] = useState<string | null>(null);
  if (turns.length === 0) return null;
  return (
    <section className="follow-block follow-block--earlier" aria-labelledby="earlier-title">
      <h2 className="follow-block__title" id="earlier-title">{t("askpage.earlier")}</h2>
      <ul className="earlier-list">
        {turns.map((turn) => {
          const answer = turn.result?.outcome === "answered" ? turn.result.answer : undefined;
          const isOpen = open === turn.id && !!answer;
          return (
            <li key={turn.id}>
              <button
                type="button"
                className="earlier-row"
                aria-expanded={answer ? isOpen : undefined}
                onClick={() => {
                  if (answer) setOpen(isOpen ? null : turn.id);
                  else onRetry(turn); // a question that failed can be run again from here
                }}
              >
                <span className="earlier-row__q">
                  <img src={iconChevDown} width={16} height={16} alt="" className="earlier-row__chev" />
                  <span className="earlier-row__text" dir="auto" title={turn.question}>{turn.question}</span>
                </span>
                {answer ? (
                  <span className="earlier-row__summary">{summaryOf(answer, turn.question, t)}</span>
                ) : (
                  <span className="earlier-row__summary earlier-row__summary--failed">{t("askpage.failed.retry")}</span>
                )}
              </button>
              {isOpen && answer && (
                <LangScope lang={turn.lang ?? lang}>
                  <div className="earlier-row__answer ask-scope" lang={turn.lang} dir={turn.dir}>
                    <Answer answer={answer} question={turn.question} rtl={turn.dir === "rtl"} />
                  </div>
                </LangScope>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
