import { LangScope, useI18n } from "../../../lib/i18n";
import type { Candidate, Turn } from "../types";
import { Answer } from "./Answer";
import { LoadingCard } from "./LoadingCard";
import { ClarificationCard, EmptyResultCard, FailedCard, NotAvailableCard, RefusedCard } from "./OutcomeCards";

export interface TurnActions {
  onAsk: (q: string) => void;
  onChoose: (turn: Turn, c: Candidate) => void;
  onRetry: (turn: Turn) => void;
  onEdit: (turn: Turn) => void;
  /** Back to the empty state with the example questions. */
  onShowExamples: () => void;
}

/** The newest turn, in the state it is in: loading, or one of the five outcomes in the language of the answer. */
export function TurnView({ turn, actions }: { turn: Turn; actions: TurnActions }) {
  const { t, lang } = useI18n();
  const own = turn.status === "done" ? turn.lang : undefined;
  return (
    <section className="ask-turn" aria-label={t("askpage.sr.turn", { q: turn.question })}>
      {turn.candidate && <p className="ask-turn__about">{t("askpage.about", { name: "\u2068" + turn.candidate.name + "\u2069" })}</p>}
      <LangScope lang={own ?? lang}>
        <div className="ask-scope" lang={own} dir={own && turn.dir}>
          <TurnBody turn={turn} actions={actions} />
        </div>
      </LangScope>
    </section>
  );
}

function TurnBody({ turn, actions }: { turn: Turn; actions: TurnActions }) {
  const { lang } = useI18n();
  const r = turn.result;
  if (turn.status === "loading" || !r) return <LoadingCard slow={turn.slow} />;
  switch (r.outcome) {
    case "answered":
      return r.answer.empty ? (
        <EmptyResultCard facts={r.answer.facts} onAsk={actions.onAsk} />
      ) : (
        <Answer answer={r.answer} question={turn.question} rtl={turn.dir ? turn.dir === "rtl" : lang === "ar"} />
      );
    case "clarification":
      return <ClarificationCard prompt={r.prompt} candidates={r.candidates} onChoose={(c) => actions.onChoose(turn, c)} onRephrase={() => actions.onEdit(turn)} />;
    case "not_available":
      return <NotAvailableCard onAsk={actions.onAsk} onShowExamples={actions.onShowExamples} />;
    case "refused":
      return <RefusedCard reason={r.reason} />;
    case "failed":
      return <FailedCard cause={r.cause} reference={r.reference} detail={r.detail} onRetry={() => actions.onRetry(turn)} onEdit={() => actions.onEdit(turn)} />;
  }
}
