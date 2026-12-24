import { useI18n } from "../../lib/i18n";
import { PencilIcon } from "../../pages/invoices/components/icons";

/** Edit and delete at the end of a row. Each button names its record for screen readers. With `closeLabel` the record is closed, not deleted. */
export function RowActions({ name, onEdit, onDelete, closeLabel }: { name: string; onEdit?: () => void; onDelete?: () => void; closeLabel?: string }) {
  const { t } = useI18n();
  const remove = closeLabel ?? t("ui.delete");
  return (
    <span className="row-actions">
      {onEdit && (
        <button type="button" className="icon-btn" title={t("ui.edit")} aria-label={`${t("ui.edit")} ${name}`} onClick={onEdit}>
          <PencilIcon />
        </button>
      )}
      {onDelete && (
        <button type="button" className="icon-btn icon-btn--danger" title={remove} aria-label={`${remove} ${name}`} onClick={onDelete}>
          {closeLabel ? <CloseAccountIcon /> : <TrashIcon />}
        </button>
      )}
    </span>
  );
}

export function TrashIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.5 4.5h11M6 4.5V3h4v1.5M4 4.5l.6 8.5h6.8l.6-8.5M6.7 7v3.7M9.3 7v3.7" />
    </svg>
  );
}

function CloseAccountIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" aria-hidden="true">
      <circle cx="8" cy="8" r="5.5" />
      <path d="M4.2 4.2l7.6 7.6" />
    </svg>
  );
}
