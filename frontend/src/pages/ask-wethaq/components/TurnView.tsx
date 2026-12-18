import { useState } from "react";
import { useI18n } from "../../../lib/i18n";
import type { Candidate, Turn } from "../types";
import { AnswerCard } from "./AnswerCard";
import { AnswerMeta } from "./AnswerMeta";
import { NextQuestions } from "./FollowUps";
import { SourcesPanel } from "./SourcesPanel";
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

/** The newest turn, in the state it is in: loading (D) or one of the five outcomes. */
export function TurnView({ turn, actions }: { turn: Turn; actions: TurnActions }) {
  const { t } = useI18n();
  return (
    <section className="ask-turn" aria-label={t("askpage.sr.turn", { q: turn.question })}>
      <TurnBody turn={turn} actions={actions} />
    </section>
  );
}

function TurnBody({ turn, actions }: { turn: Turn; actions: TurnActions }) {
  const r = turn.result;
  const [sourcesOpen, setSourcesOpen] = useState(r?.outcome === "answered" && !!r.answer.defaultSourcesOpen);

  if (turn.status === "loading" || !r) return <LoadingCard slow={turn.slow} />;

  switch (r.outcome) {
    case "answered":
      if (r.answer.empty) {
        return (
          <EmptyResultCard
            context={r.answer.subtitle}
            message={r.answer.empty.message}
            suggestions={r.answer.suggestions}
            onAsk={actions.onAsk}
          />
        );
      }
      return (
        <>
          <AnswerCard answer={r.answer} />
          <AnswerMeta answer={r.answer} sourcesOpen={sourcesOpen} onToggleSources={() => setSourcesOpen((o) => !o)} />
          {sourcesOpen && r.answer.sources && <SourcesPanel sources={r.answer.sources} />}
          <NextQuestions items={r.answer.suggestions} onAsk={actions.onAsk} />
        </>
      );
    case "clarification":
      return (
        <ClarificationCard
          prompt={r.prompt}
          candidates={r.candidates}
          onChoose={(c) => actions.onChoose(turn, c)}
          onRephrase={() => actions.onEdit(turn)}
        />
      );
    case "not_available":
      return <NotAvailableCard suggestions={r.suggestions} onAsk={actions.onAsk} onShowExamples={actions.onShowExamples} />;
    case "refused":
      return <RefusedCard message={r.message} action={r.action} reason={r.reason} />;
    case "failed":
      return <FailedCard reference={r.reference} unavailable={r.unavailable} onRetry={() => actions.onRetry(turn)} onEdit={() => actions.onEdit(turn)} />;
  }
}
