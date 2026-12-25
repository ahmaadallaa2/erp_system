import { useI18n } from "../../lib/i18n";
import { StateCard } from "../../pages/invoices/components/InvoiceStates";
import { AlertIcon } from "../../pages/invoices/components/icons";

/** Placeholder of a record that is being read. */
export function LoadingCard() {
  const { t } = useI18n();
  return (
    <div className="panel" aria-busy="true">
      <p className="sr-only" role="status">{t("ui.loading")}</p>
      {[220, 340, 280, 160].map((w) => <span key={w} className="skel panel__skel" style={{ inlineSize: w }} aria-hidden="true" />)}
    </div>
  );
}

/** A record that could not be read: no permission, not there (any more), or a failed request, which can be tried again. */
export function ErrorState({ forbidden, missing, message, retry }: { forbidden?: boolean; missing?: boolean; /** Dictionary prefix of another reason (`<key>.title`, `<key>.body`). */ message?: string; retry?: () => void }) {
  const { t } = useI18n();
  const key = message ? message : forbidden ? "access.noAccess" : missing ? "ui.gone" : "ui.err";
  return (
    <div role="alert">
      <StateCard tone="danger" icon={<AlertIcon />} title={t(key + ".title")} body={t(key + ".body")} action={forbidden || missing || !retry ? null : <button type="button" className="btn btn--primary" onClick={retry}>{t("sales.err.retry")}</button>} />
    </div>
  );
}
