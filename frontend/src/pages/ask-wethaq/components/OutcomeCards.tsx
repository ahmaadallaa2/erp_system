import { useI18n } from "../../../lib/i18n";
import { serverText } from "../../../lib/serverText";
import { known } from "../format";
import type { AnswerFacts, Candidate, FailCause, RefusedReason } from "../types";
import iconAlert from "../assets/icon-alert.svg";
import iconChevLeftMd from "../assets/icon-chevleft-md.svg";
import iconHelp from "../assets/icon-help.svg";
import iconInfo from "../assets/icon-info.svg";
import iconLockLg from "../assets/icon-lock-lg.svg";
import { AnswerFactsList } from "./AnswerFactsList";
import { MessageCard } from "./MessageCard";

/** Questions that the first tools can answer. They are fixed: the server suggests none (contract, section C). */
const EXAMPLES = ["askpage.q.sales1", "askpage.q.sales2", "askpage.q.stock2"];

function ExampleChips({ onAsk }: { onAsk: (q: string) => void }) {
  const { t } = useI18n();
  return (
    <div className="next-chips msg-card__chips">
      {EXAMPLES.map((key) => (
        <button key={key} type="button" className="next-chip" onClick={() => onAsk(t(key))}>{t(key)}</button>
      ))}
    </div>
  );
}

/** The agent asks back. Choosing a match runs the question again with it, without retyping. */
export function ClarificationCard({ prompt, candidates, onChoose, onRephrase }: {
  prompt: string;
  candidates: Candidate[];
  onChoose: (c: Candidate) => void;
  onRephrase: () => void;
}) {
  const { t } = useI18n();
  return (
    <>
      <MessageCard tone="info" icon={iconHelp} title={prompt || t("askpage.clar.title")} className="msg-card--clar">
        {candidates.length > 0 && (
          <ul className="clar-options">
            {candidates.map((c) => (
              <li key={c.id}>
                <button type="button" className="clar-option" onClick={() => onChoose(c)}>
                  <span className="clar-option__text">
                    {/* A long name is cut to one line; the full name is on hover (frame N). */}
                    <span className="clar-option__label" title={c.name}><bdi>{c.name}</bdi></span>
                    <span className="clar-option__meta">
                      <span>{known(t, "askpage.type." + c.type, c.type)}</span>
                      <span className="num">{c.code}</span>
                      {!c.active && <span>{t("ui.inactive")}</span>}
                    </span>
                  </span>
                  <img className="clar-option__chev" src={iconChevLeftMd} width={18} height={18} alt="" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <button type="button" className="text-link" onClick={onRephrase}>{t(candidates.length ? "askpage.clar.rephrase" : "askpage.clar.complete")}</button>
      </MessageCard>
      {candidates.length > 0 && <p className="msg-hint">{t("askpage.clar.hint")}</p>}
    </>
  );
}

/** The tools ran and the period has no documents: say what was looked for, and never show a total of zero as an answer. */
export function EmptyResultCard({ facts, onAsk }: { facts: AnswerFacts; onAsk: (q: string) => void }) {
  const { t } = useI18n();
  return (
    <MessageCard tone="neutral" icon={iconInfo} title={t("askpage.empty.title")} className="msg-card--empty">
      <AnswerFactsList facts={facts} />
      <p className="msg-card__text">{t("askpage.empty.body")}</p>
      <ExampleChips onAsk={onAsk} />
    </MessageCard>
  );
}

/** No tool can answer. */
export function NotAvailableCard({ onAsk, onShowExamples }: { onAsk: (q: string) => void; onShowExamples: () => void }) {
  const { t } = useI18n();
  return (
    <MessageCard tone="neutral" icon={iconInfo} title={t("askpage.na.title")}>
      <p className="msg-card__text">{t("askpage.na.body")}</p>
      <ExampleChips onAsk={onAsk} />
      <div className="msg-card__actions msg-card__actions--tight">
        <button type="button" className="text-link" onClick={onShowExamples}>{t("askpage.na.examples")}</button>
      </div>
    </MessageCard>
  );
}

/** Ask Wethaq will not do this: it never writes, and it respects the permissions of the user. */
export function RefusedCard({ reason }: { reason: RefusedReason }) {
  const { t } = useI18n();
  return (
    <MessageCard tone="neutral" icon={iconLockLg} title={t(`askpage.refused.${reason}.title`)}>
      <p className="msg-card__text">{t(`askpage.refused.${reason}.body`)}</p>
    </MessageCard>
  );
}

/** No answer. The question is kept: try again runs it as it is, edit puts it back in the box. */
export function FailedCard({ cause, reference, detail, onRetry, onEdit }: { cause: FailCause; reference?: string; detail?: string; onRetry: () => void; onEdit: () => void }) {
  const { t } = useI18n();
  // A question the server refused is refused again as it is.
  const again = cause !== "question";
  return (
    <MessageCard tone={cause === "unavailable" ? "neutral" : "error"} icon={cause === "unavailable" ? iconInfo : iconAlert} title={t(`askpage.fail.${cause}.title`)} corner={reference ? t("askpage.failed.ref", { ref: "\u2066" + reference + "\u2069" }) : undefined}>
      <p className="msg-card__text">
        {t(`askpage.fail.${cause}.body`)}
        {detail && <bdi className="msg-card__detail">{serverText(t, detail)}</bdi>}
      </p>
      <div className="msg-card__actions">
        {again && <button type="button" className="primary-btn" onClick={onRetry}>{t("askpage.failed.retry")}</button>}
        <button type="button" className={again ? "text-link" : "primary-btn"} onClick={onEdit}>{t("askpage.failed.edit")}</button>
      </div>
    </MessageCard>
  );
}
