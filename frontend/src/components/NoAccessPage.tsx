import { useEffect } from "react";
import { useNavigate } from "react-router";
import { hasNoCompany } from "../lib/access";
import { useI18n } from "../lib/i18n";
import { navRoute } from "../lib/routes";
import type { Session } from "../lib/session";
import iconDashboard from "../pages/dashboard/assets/icon-dashboard.svg";
import { StateCard } from "../pages/invoices/components/InvoiceStates";
import { AlertIcon } from "../pages/invoices/components/icons";
import "../pages/invoices/invoices.css";
import { PageTopbar } from "./PageTopbar";
import { Sidebar } from "./Sidebar";

/** Shown instead of a page the user's roles do not open, and to an account that is not linked to a company. */
export function NoAccessPage({ session, active }: { session: Session; active: string }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const reason = hasNoCompany(session) ? "noCompany" : "noAccess";

  useEffect(() => {
    document.title = t(`access.${reason}.title`) + " · Wethaq";
  }, [t, reason]);

  return (
    <div className="shell">
      <Sidebar session={session} active={active} onNavigate={(id) => navigate(navRoute(id) ?? "/")} onOpenAssistant={() => navigate("/ask")} />
      <div className="main">
        <PageTopbar title={t(active === "dashboard" ? "topbar.title" : "nav." + active)} icon={iconDashboard} session={session} />
        <main className="content" id="main-content">
          <StateCard tone="danger" icon={<AlertIcon />} title={t(`access.${reason}.title`)} body={t(`access.${reason}.body`)} action={null} />
        </main>
      </div>
    </div>
  );
}
