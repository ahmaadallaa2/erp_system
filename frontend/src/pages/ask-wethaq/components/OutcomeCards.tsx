import { Link } from "react-router";
import { useI18n } from "../../../lib/i18n";
import { safeInternalPath } from "../../../lib/routes";
import type { Candidate } from "../types";
import iconAlert from "../assets/icon-alert.svg";
import iconArrowLeftXs from "../assets/icon-arrowleft-xs.svg";
import iconChevLeftMd from "../assets/icon-chevleft-md.svg";
import iconHelp from "../assets/icon-help.svg";
import iconInfo from "../assets/icon-info.svg";
import iconLockLg from "../assets/icon-lock-lg.svg";
import { MessageCard } from "./MessageCard";

/** Frame C. Choosing a match runs the question again with it, without retyping. */
export function ClarificationCard({ prompt, candidates, onChoose, onRephrase }: {
  prompt: string;
  candidates: Candidate[];
  onChoose: (c: Candidate) => void;
  onRephrase: () => void;
}) {
  const { t } = useI18n();
  return (
    <>
      <MessageCard tone="info" icon={iconHelp} title={prompt} className="msg-card--clar">
        <ul className="clar-options">
          {candidates.map((c) => (
            <li key={c.id}>
              <button type="button" className="clar-option" onClick={() => onChoose(c)}>
                <span className="clar-option__text">
                  {/* A long name is cut to one line; the full name is on hover and in the button label (frame N). */}
                  <span className="clar-option__label" dir="auto" title={c.label}>{c.label}</span>
                  <span className="clar-option__meta">{c.meta}</span>
                </span>
                <img className="clar-option__chev" src={iconChevLeftMd} width={18} height={18} alt="" />
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="text-link" onClick={onRephrase}>{t("askpage.clar.rephrase")}</button>
      </MessageCard>
      <p className="msg-hint">{t("askpage.clar.hint")}</p>
    </>
  );
}

/** Frame K. The tools ran but the period has no data: say what was searched and offer other periods. */
export function EmptyResultCard({ context, message, suggestions, onAsk }: {
  context: string;
  message: string;
  suggestions: string[];
  onAsk: (q: string) => void;
}) {
  const { t } = useI18n();
  return (
    <MessageCard tone="neutral" icon={iconInfo} title={t("askpage.empty.title")} className="msg-card--empty">
      <p className="msg-card__context">{context}</p>
      <p className="msg-card__text">{message}</p>
      {suggestions.length > 0 && (
        <div className="next-chips msg-card__chips">
          {suggestions.map((q) => (
            <button key={q} type="button" className="next-chip" onClick={() => onAsk(q)}>{q}</button>
          ))}
        </div>
      )}
    </MessageCard>
  );
}

/** Frame E. */
export function NotAvailableCard({ suggestions, onAsk, onShowExamples }: { suggestions: string[]; onAsk: (q: string) => void; onShowExamples: () => void }) {
  const { t } = useI18n();
  return (
    <MessageCard tone="neutral" icon={iconInfo} title={t("askpage.na.title")}>
      <p className="msg-card__text">{t("askpage.na.body")}</p>
      {suggestions.length > 0 && (
        <div className="next-chips msg-card__chips">
          {suggestions.map((q) => (
            <button key={q} type="button" className="next-chip" onClick={() => onAsk(q)}>{q}</button>
          ))}
        </div>
      )}
      <div className="msg-card__actions msg-card__actions--tight">
        <button type="button" className="text-link" onClick={onShowExamples}>{t("askpage.na.examples")}</button>
      </div>
    </MessageCard>
  );
}

/** Frame F. Ask Wethaq never writes; the button opens the screen that can. */
export function RefusedCard({ message, action, reason = "write" }: { message: string; action?: { label: string; href: string }; reason?: "write" | "permission" }) {
  const { t } = useI18n();
  // The target comes from the agent's answer, so it only opens when it is a path of this app.
  const to = action ? safeInternalPath(action.href) : null;
  return (
    <MessageCard tone="neutral" icon={iconLockLg} title={t(reason === "permission" ? "askpage.refused.permTitle" : "askpage.refused.title")}>
      <p className="msg-card__text">{message}</p>
      {action && to && (
        <div className="msg-card__actions">
          <Link className="outline-link" to={to}>
            <span>{action.label}</span>
            <img className="outline-link__arrow" src={iconArrowLeftXs} width={16} height={16} alt="" />
          </Link>
        </div>
      )}
    </MessageCard>
  );
}

/** Frame G. The question is kept: try again runs it as it is, edit puts it back in the box. */
export function FailedCard({ reference, unavailable, onRetry, onEdit }: { reference?: string; unavailable?: boolean; onRetry: () => void; onEdit: () => void }) {
  const { t } = useI18n();
  return (
    <MessageCard
      tone="error"
      icon={iconAlert}
      title={t(unavailable ? "askpage.off.title" : "askpage.failed.title")}
      corner={reference ? t("askpage.failed.ref", { ref: reference }) : undefined}
    >
      <p className="msg-card__text">{t(unavailable ? "askpage.off.body" : "askpage.failed.body")}</p>
      <div className="msg-card__actions">
        <button type="button" className="primary-btn" onClick={onRetry}>{t("askpage.failed.retry")}</button>
        <button type="button" className="text-link" onClick={onEdit}>{t("askpage.failed.edit")}</button>
      </div>
    </MessageCard>
  );
}
