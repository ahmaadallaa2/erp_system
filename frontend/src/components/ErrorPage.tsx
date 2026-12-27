import { useI18n } from "../lib/i18n";
import { useTitle } from "../lib/useTitle";
import { StateCard } from "../pages/invoices/components/InvoiceStates";
import { AlertIcon } from "../pages/invoices/components/icons";
import "../pages/invoices/invoices.css";

/** A page that broke while it was drawn, or whose code could not be fetched. The way out is to load it again. */
export function ErrorPage() {
  const { t } = useI18n();
  useTitle(t("crash.title"));
  return (
    <div className="shell shell--alone">
      <main className="main sales-main">
        <StateCard
          icon={<AlertIcon />} title={t("crash.title")} body={t("crash.body")}
          action={
            <div className="crash-actions">
              <button type="button" className="btn btn--primary" onClick={() => window.location.reload()}>{t("crash.reload")}</button>
              <a className="btn btn--outline" href="/">{t("crash.home")}</a>
            </div>
          }
        />
      </main>
    </div>
  );
}
