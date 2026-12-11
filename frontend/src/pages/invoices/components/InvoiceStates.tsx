import type { ReactNode } from "react";
import { useI18n } from "../../../lib/i18n";
import { useKind } from "../lib/kind";
import { AlertIcon, CloseIcon, DocIcon, SearchIcon } from "./icons";

export function StateCard({ icon, title, body, action, tone }: { icon: ReactNode; title: string; body: string; action: ReactNode; tone?: "danger" }) {
  return (
    <div className="state-card">
      <span className={"state-card__icon" + (tone ? " state-card__icon--" + tone : "")}>{icon}</span>
      <h2 className="state-card__title">{title}</h2>
      <p className="state-card__body">{body}</p>
      {action}
    </div>
  );
}

/** Frame C: no invoices exist yet. The button is the same unavailable "New invoice" as in the page header. */
export function EmptyCard({ newLabel, soon }: { newLabel: string; soon: string }) {
  const { t } = useI18n();
  const { ns } = useKind();
  return (
    <StateCard
      icon={<DocIcon />}
      title={t(`${ns}.empty.title`)}
      body={t("sales.empty.body")}
      action={
        <button type="button" className="btn btn--primary" aria-disabled="true" title={soon} onClick={(e) => e.preventDefault()}>
          {newLabel}
        </button>
      }
    />
  );
}

/** Frame D: filters leave nothing. The active filters show as chips above the card. */
export function NoResultsCard({ onClear }: { onClear: () => void }) {
  const { t } = useI18n();
  return (
    <StateCard
      icon={<SearchIcon />}
      title={t("sales.none.title")}
      body={t("sales.none.body")}
      action={<button type="button" className="btn btn--outline" onClick={onClear}>{t("sales.none.clear")}</button>}
    />
  );
}

/** Frame E: the list could not be fetched. */
export function ErrorCard({ onRetry }: { onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <div role="alert">
      <StateCard
        tone="danger"
        icon={<AlertIcon />}
        title={t("sales.err.title")}
        body={t("sales.err.body")}
        action={<button type="button" className="btn btn--primary" onClick={onRetry}>{t("sales.err.retry")}</button>}
      />
    </div>
  );
}

/** One chip per active filter; a chip without `onRemove` (the fixed period) has no remove button. */
export function FilterChip({ label, removeLabel, onRemove }: { label: string; removeLabel?: string; onRemove?: () => void }) {
  return (
    <span className="filter-chip" style={onRemove ? undefined : { paddingInlineEnd: 12 }}>
      {label}
      {onRemove && (
        <button type="button" aria-label={removeLabel} onClick={onRemove}><CloseIcon /></button>
      )}
    </span>
  );
}
