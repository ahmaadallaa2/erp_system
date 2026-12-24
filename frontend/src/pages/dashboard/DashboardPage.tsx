import { navRoute } from "../../lib/routes";
import { useCallback, useEffect } from "react";
import { useLocation, useNavigate } from "react-router";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { Sidebar } from "../../components/Sidebar";
import { PageTopbar } from "../../components/PageTopbar";
import { AskCard } from "./components/AskCard";
import { LiveFollowUp, LiveKpis, RecentInvoices } from "./components/Live";
import { StateCard } from "../invoices/components/InvoiceStates";
import { AlertIcon } from "../invoices/components/icons";
import { loadDashboard, NO_DASHBOARD } from "./dashboardApi";
import iconDashboard from "./assets/icon-dashboard.svg";
import "../invoices/invoices.css";

function scrollToId(id: string) {
  const el = document.getElementById(id);
  if (!id || id === "top" || !el) window.scrollTo({ top: 0, behavior: "smooth" });
  else el.scrollIntoView({ behavior: "smooth", block: "start" });
}

/**
 * The dashboard shows only figures the API provides (dashboardApi.ts), for the areas the user's roles read: totals,
 * draft invoices and the latest invoices. The sample-data version (period filters, charts, P&L, sales mix, a chat that answered from
 * sample numbers) was taken off the page because its figures did not come from the company's data.
 */
export function DashboardPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const load = useCallback(() => loadDashboard(session.access), [session.access]);
  const { status, data, forbidden, reload } = useRemote(load, NO_DASHBOARD);
  const loading = status === "loading";
  const invoices = data.sales !== null || data.purchases !== null;
  // A user without a business role: the server sends no section at all.
  const nothing = status === "ready" && !invoices && !data.inventory && !data.payments;

  // Arriving from another page's sidebar: open at the section that was chosen there.
  const location = useLocation();
  useEffect(() => {
    const state = location.state as { scrollTo?: string } | null;
    if (!state?.scrollTo) return;
    const timer = window.setTimeout(() => document.getElementById(state.scrollTo ?? "")?.scrollIntoView({ block: "start" }), 0);
    return () => window.clearTimeout(timer);
  }, [location.state]);

  useEffect(() => {
    document.title = t("topbar.title") + " · Wethaq";
  }, [t]);

  // Questions go to the Ask Wethaq page, where the analytics agent answers them from the company's data.
  const ask = useCallback((text: string) => {
    if (text.trim()) navigate("/ask", { state: { question: text.trim() } });
  }, [navigate]);

  return (
    <div className="shell">
      <Sidebar
        session={session}
        active="dashboard"
        onNavigate={(id, target) => {
          const route = navRoute(id);
          if (route) navigate(route);
          else scrollToId(target);
        }}
        onOpenAssistant={() => navigate("/ask")}
      />

      <div className="main">
        <PageTopbar title={t("topbar.title")} icon={iconDashboard} session={session} />

        <main className="content" id="top">
          {status === "error" ? (
            <StateCard
              tone="danger"
              icon={<AlertIcon />}
              title={t(forbidden ? "dash.err.forbidden" : "dash.err.title")}
              body={t(forbidden ? "dash.err.forbiddenBody" : "dash.err.body")}
              action={forbidden ? null : <button type="button" className="btn btn--primary" onClick={reload}>{t("sales.err.retry")}</button>}
            />
          ) : nothing ? (
            <StateCard icon={<AlertIcon />} title={t("access.noRole.title")} body={t("access.noRole.body")} action={null} />
          ) : (
            <>
              <LiveKpis data={data} loading={loading} />
              <AskCard onAsk={ask} />
              <LiveFollowUp data={data} loading={loading} />
              {(loading || invoices) && <RecentInvoices data={data} loading={loading} />}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
