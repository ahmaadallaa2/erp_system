import { useEffect, useState } from "react";
import { PageShell } from "../../components/ui/PageShell";
import { TabList, tabPanelId } from "../../components/TabList";
import { preloadPlot } from "../../components/charts/Chart";
import { can, seesWholeCompany } from "../../lib/access";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { StateCard } from "../invoices/components/InvoiceStates";
import { AlertIcon } from "../invoices/components/icons";
import { FilterBar, Shown } from "./components/FilterBar";
import { useFilters } from "./filters";
import { FinanceDashboard } from "./views/FinanceDashboard";
import { InventoryDashboard } from "./views/InventoryDashboard";
import { OverviewDashboard } from "./views/OverviewDashboard";
import { PurchasesDashboard } from "./views/PurchasesDashboard";
import { SalesDashboard } from "./views/SalesDashboard";
import type { ViewBase } from "./viewsApi";
import "./dashboard-views.css";

const PAGES = { overview: OverviewDashboard, sales: SalesDashboard, purchases: PurchasesDashboard, inventory: InventoryDashboard, finance: FinanceDashboard };
const READS = ["sales.invoice.view", "purchases.invoice.view", "inventory.stock_balance.view", "accounting.reports.view", "accounting.payment.view"];

/**
 * The dashboard: one page with a view per area the user reads, under one filter bar. The tab, the period and the branch
 * live in the address. Every figure comes from GET /api/dashboard/<view>/; the page only prints and draws it.
 */
export function DashboardPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const noBranch = !seesWholeCompany(session) && !session.user?.branch_id;
  const noRole = !READS.some((action) => can(session.user, action));
  return (
    <PageShell session={session} active="dashboard" title={t("topbar.title")}>
      {noRole ? (
        <StateCard icon={<AlertIcon />} title={t("access.noRole.title")} body={t("access.noRole.body")} action={null} />
      ) : noBranch ? (
        <StateCard icon={<AlertIcon />} title={t("doc.noBranch.title")} body={t("dv.noBranch")} action={null} />
      ) : (
        <Views session={session} />
      )}
    </PageShell>
  );
}

function Views({ session }: { session: Session }) {
  const { t } = useI18n();
  const filters = useFilters(session);
  const [shown, setShown] = useState<ViewBase | null>();
  useEffect(preloadPlot, []);
  // On a phone the tabs scroll sideways: bring the chosen one into sight, without moving the page.
  useEffect(() => {
    document.getElementById("dashboard-tab-" + filters.view)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [filters.view]);
  const Page = PAGES[filters.view];
  return (
    <div className="dash">
      <div className="dash__bar">
        <TabList id="dashboard" label={t("topbar.title")} tabs={filters.views.map((id) => ({ id, label: t("dv.tab." + id) }))} value={filters.view} onChange={(id) => filters.set({ tab: id === "overview" ? "" : id })} />
        <FilterBar filters={filters} shown={shown} />
      </div>
      <Shown filters={filters} shown={shown} />
      <div className="dash__view" role="tabpanel" id={tabPanelId("dashboard")} aria-labelledby={"dashboard-tab-" + filters.view}>
        <Page key={filters.view} session={session} filters={filters} onShown={setShown} />
      </div>
    </div>
  );
}
