import { Link, useLocation } from "react-router";
import { hasNoCompany } from "../lib/access";
import { useI18n } from "../lib/i18n";
import type { Session } from "../lib/session";
import { useTitle } from "../lib/useTitle";
import { StateCard } from "../pages/invoices/components/InvoiceStates";
import { AlertIcon } from "../pages/invoices/components/icons";
import "../pages/invoices/invoices.css";
import { pageLabel } from "./nav";
import { PageTopbar } from "./PageTopbar";
import { Sidebar } from "./Sidebar";

/** Shown instead of a page the user's roles do not open, to an account that is not linked to a company, and for an address that has no page. */
export function NoAccessPage({ session, active = "" }: { session: Session; active?: string }) {
  const { t } = useI18n();
  const { pathname, search } = useLocation();
  const reason = hasNoCompany(session) ? "noCompany" : active ? "noAccess" : "notFound";

  useTitle(t(`access.${reason}.title`));

  return (
    <div className="shell">
      <Sidebar session={session} active={active} />
      <div className="main">
        <PageTopbar title={!active ? t("access.notFound.title") : t(active === "dashboard" ? "topbar.title" : pageLabel(active, pathname, search))} session={session} />
        <main className="content" id="main-content">
          <StateCard tone={active ? "danger" : undefined} icon={<AlertIcon />} title={t(`access.${reason}.title`)} body={t(`access.${reason}.body`)} action={active ? null : <Link className="btn btn--primary" to="/">{t("access.notFound.go")}</Link>} />
        </main>
      </div>
    </div>
  );
}
