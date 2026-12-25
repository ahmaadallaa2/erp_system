import { useI18n } from "../../../lib/i18n";
import { factRows } from "../format";
import type { AnswerFacts } from "../types";

/** What the number is: its measure, grouping, period, scope and filters. Never hidden, so an answer to another question shows as one. */
export function AnswerFactsList({ facts }: { facts: AnswerFacts }) {
  const { t } = useI18n();
  return (
    <dl className="answer-facts" aria-label={t("askpage.f.label")}>
      {factRows(facts, t).map(([label, text]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd><bdi>{text}</bdi></dd>
        </div>
      ))}
    </dl>
  );
}
