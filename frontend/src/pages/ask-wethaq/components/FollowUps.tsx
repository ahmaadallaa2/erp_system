import { useState } from "react";
import { useI18n } from "../../../lib/i18n";
import type { Turn } from "../types";
import { currencyUnit, formatNumber } from "../format";
import iconChevDown from "../../../components/assets/icon-chevdown.svg";
import type { AnswerView } from "../types";
import { AnswerCard } from "./AnswerCard";
import { AnswerMeta } from "./AnswerMeta";
import { SourcesPanel } from "./SourcesPanel";

/** An earlier answer, opened: the same card and tools as the newest one. */
function EarlierAnswerBody({ answer }: { answer: AnswerView }) {
  const [sourcesOpen, setSourcesOpen] = useState(false);
  return (
    <>
      <AnswerCard answer={answer} />
      <AnswerMeta answer={answer} sourcesOpen={sourcesOpen} onToggleSources={() => setSourcesOpen((o) => !o)} />
      {sourcesOpen && answer.sources && <SourcesPanel sources={answer.sources} />}
    </>
  );
}

/** "Ask next" chips. Choosing one asks it in the same conversation. */
export function NextQuestions({ items, onAsk }: { items: string[]; onAsk: (q: string) => void }) {
  const { t } = useI18n();
  if (items.length === 0) return null;
  return (
    <section className="follow-block" aria-labelledby="ask-next-title">
      <h2 className="follow-block__title" id="ask-next-title">{t("askpage.askNext")}</h2>
      <div className="next-chips">
        {items.map((q) => (
          <button key={q} type="button" className="next-chip" dir="auto" onClick={() => onAsk(q)}>{q}</button>
        ))}
      </div>
    </section>
  );
}

function summaryOf(turn: Turn, rowsLabel: (n: number) => string, unitOf: (code?: string) => string): string {
  if (turn.summary) return turn.summary;
  const a = turn.result?.outcome === "answered" ? turn.result.answer : undefined;
  if (!a) return "";
  if (a.main) return formatNumber(a.main.value, a.main.format) + (a.main.format === "currency" && a.currency ? " " + unitOf(a.currency) : "");
  return rowsLabel(a.table.rows.length);
}

/** An amount (with or without its currency) is set in the numeric style; text such as "5 rows" in the regular one. */
function EarlierSummary({ text }: { text: string }) {
  const m = text.match(/^(-?[\d,]+\.\d{2})(?:\s+(\D.*))?$/); // an amount has two decimals; "5 rows" is text
  return (
    <span className={"earlier-row__summary" + (m ? " is-num" : "")}>
      {m ? (
        <>
          <span className="num">{m[1]}</span>
          {m[2] && <span className="cur">{m[2]}</span>}
        </>
      ) : (
        text
      )}
    </span>
  );
}

/** Earlier answers in this conversation, collapsed to one line each; a row opens its full answer. */
export function EarlierAnswers({ turns, onRetry }: { turns: Turn[]; onRetry: (turn: Turn) => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState<string | null>(null);
  if (turns.length === 0) return null;
  return (
    <section className="follow-block follow-block--earlier" aria-labelledby="earlier-title">
      <h2 className="follow-block__title" id="earlier-title">{t("askpage.earlier")}</h2>
      <ul className="earlier-list">
        {turns.map((turn) => {
          const answer = turn.result?.outcome === "answered" ? turn.result.answer : undefined;
          const failed = turn.result?.outcome === "failed";
          const isOpen = open === turn.id && !!answer;
          return (
            <li key={turn.id}>
              <button
                type="button"
                className="earlier-row"
                aria-expanded={answer ? isOpen : undefined}
                aria-disabled={!answer && !failed}
                onClick={() => {
                  if (answer) setOpen(isOpen ? null : turn.id);
                  else if (failed) onRetry(turn); // a question that failed can be run again from here
                }}
              >
                <span className="earlier-row__q">
                  <img src={iconChevDown} width={16} height={16} alt="" className="earlier-row__chev" />
                  <span className="earlier-row__text" dir="auto" title={turn.question}>{turn.question}</span>
                </span>
                {failed ? (
                  <span className="earlier-row__summary earlier-row__summary--failed">{t("askpage.failed.retry")}</span>
                ) : (
                  <EarlierSummary text={summaryOf(turn, (n) => t("askpage.rows", { n }), (c) => currencyUnit(c, t))} />
                )}
              </button>
              {isOpen && answer && (
                <div className="earlier-row__answer">
                  <EarlierAnswerBody answer={answer} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
