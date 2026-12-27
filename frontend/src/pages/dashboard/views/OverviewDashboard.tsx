import { useCallback, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { can } from "../../../lib/access";
import { useI18n } from "../../../lib/i18n";
import { useRemote } from "../../../lib/useRemote";
import { AskBar } from "../components/AskBar";
import { Card, type Source } from "../components/Card";
import { KpiBand, type KpiItem } from "../components/KpiBand";
import { LiveFollowUp, RecentInvoices } from "../components/Live";
import { TrendCard, type MonthSeries } from "../components/TrendCard";
import { loadDashboard, NO_DASHBOARD } from "../dashboardApi";
import { YearStage, type StageMeasure } from "../stage/YearStage";
import type { InvoiceMonth, Overview } from "../viewsApi";
import { CashCard, ProfitCard } from "./FinanceDashboard";
import { inMoney, spark, useView, type ViewProps } from "./parts";

const MAX_KPIS = 4;

/** Money first, then stock: as many as the user reads, up to four. The first one with days goes on the stage. */
function useKpis(d: Overview | null): KpiItem[] {
  const { t } = useI18n();
  if (!d) return [];
  const { sales, purchases, profit, cash, inventory } = d;
  return [
    sales && { label: t("dv.sales"), figure: sales.total, polarity: "up-good" as const, months: spark(sales.monthly, (m) => m.total) },
    purchases && { label: t("dv.purchases"), figure: purchases.total, months: spark(purchases.monthly, (m) => m.total) },
    profit && { label: t("dv.netProfit"), figure: profit.net_profit, polarity: "up-good" as const, months: spark(profit.monthly, (m) => m.net_profit) },
    cash && { label: t("dv.netCash"), figure: cash.net, polarity: "up-good" as const, months: spark(cash.monthly, (m) => m.net) },
    inventory && { label: t("dv.stockValue"), figure: { value: inventory.value }, note: t("dv.stockValueNote") },
    inventory && { label: t("dv.lowStock"), figure: { value: inventory.low_stock_count }, count: true, note: t("dv.lowStockNote") },
    inventory && { label: t("dv.items"), figure: { value: inventory.items }, count: true, note: t("dv.itemsNote") },
  ].filter((k): k is NonNullable<typeof k> => !!k).slice(0, MAX_KPIS);
}

/** Sales beside purchases, or the one of them that the user reads. */
function InvoicesCard({ source, d, sales, purchases }: { source: Source; d: Overview | null; sales: boolean; purchases: boolean }) {
  const { t } = useI18n();
  type Row = InvoiceMonth & { bought: string | null };
  const main = sales ? d?.sales : d?.purchases;
  const bought = new Map(d?.purchases?.monthly.map((m) => [m.month, m.total]));
  const months = d ? (main?.monthly.map((m): Row => ({ ...m, bought: bought.get(m.month) ?? null })) ?? null) : undefined;
  const both = sales && purchases;
  const series: MonthSeries<Row>[] = [
    { label: t(sales ? "dv.sales" : "dv.purchases"), tone: "main", value: (m) => m.total },
    ...(both ? [{ label: t("dv.purchases"), tone: "compare" as const, value: (m: Row) => m.bought }] : []),
  ];
  const title = t(both ? "dv.overview.main" : sales ? "dv.overview.sales" : "dv.purchases.main");
  return <TrendCard source={source} title={title} sub={inMoney(t, "dv.postedInvoices")} months={months} series={series} height={320} empty={t("dv.empty.invoices")} />;
}

/** Where do we stand, and what waits for me? */
export function OverviewDashboard(props: ViewProps) {
  const { t } = useI18n();
  const { user, access } = props.session;
  const navigate = useNavigate();
  const { data: d, source } = useView("overview", props);
  const sales = can(user, "sales.invoice.view");
  const purchases = can(user, "purchases.invoice.view");
  const profit = can(user, "accounting.reports.view");
  const cash = can(user, "accounting.payment.view");
  const items = useKpis(d);

  // What waits for the user and the newest invoices are of today, so the filters do not touch them.
  const { data: now, ...today } = useRemote(useCallback(() => loadDashboard(access), [access]), NO_DASHBOARD);
  const waiting = (title: string, height: number, ready: ReactNode) =>
    today.status === "error" ? <Card source={today} title={t(title)} height={height}>{null}</Card> : ready;

  // Questions go to the Ask Wethaq page, where the analytics agent answers them from the company's data.
  const ask = useCallback((text: string) => {
    if (text.trim()) navigate("/ask", { state: { question: text.trim() } });
  }, [navigate]);

  // The field shows sales and purchases; whoever reads neither starts with the plain figures.
  const measures: StageMeasure[] = d
    ? [d.sales && { id: "sales" as const, item: items[0], monthly: d.sales.monthly }, d.purchases && { id: "purchases" as const, item: items[d.sales ? 1 : 0], monthly: d.purchases.monthly }].filter((m) => !!m)
    : [];
  const label = t("a11y.kpis");

  return (
    <>
      {sales || purchases ? (
        <YearStage session={props.session} filters={props.filters} source={source} base={d} measures={measures} cells={items.slice(1)} expect={MAX_KPIS - 1} label={label} />
      ) : (
        <KpiBand source={source} cells={3} label={label} items={items} />
      )}
      <AskBar onAsk={ask} />
      <div className="dash-row dash-row--lead">
        {(sales || purchases) && <InvoicesCard source={source} d={d} sales={sales} purchases={purchases} />}
        {waiting("fu.title", 240, <LiveFollowUp data={now} loading={today.status === "loading"} />)}
      </div>
      {(profit || cash) && (
        <div className="dash-row">
          {profit && <ProfitCard source={source} months={d ? (d.profit ? d.profit.monthly : null) : undefined} notes={d?.notes} />}
          {cash && <CashCard source={source} cash={d ? d.cash : undefined} />}
        </div>
      )}
      {(sales || purchases) && <div className="dash-row">{waiting("tx.title", 420, <RecentInvoices data={now} loading={today.status === "loading"} />)}</div>}
    </>
  );
}
