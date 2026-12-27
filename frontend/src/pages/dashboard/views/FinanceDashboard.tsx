import { useI18n } from "../../../lib/i18n";
import { KpiBand } from "../components/KpiBand";
import { RankCard } from "../components/RankCard";
import type { Source } from "../components/Card";
import { TrendCard } from "../components/TrendCard";
import type { Ages, Cash, NetProfitMonth, ViewBase } from "../viewsApi";
import { inMoney, moneyOf, noteTexts, spark, useView, type ViewProps } from "./parts";

export function ProfitCard({ source, months, notes, height }: { source: Source; /** To match the chart beside it. */ height?: number; months: NetProfitMonth[] | null | undefined; notes: string[] | undefined }) {
  const { t } = useI18n();
  return (
    <TrendCard
      source={source} title={t("dv.profit.main")} sub={inMoney(t, "dv.fromLedger")} months={months} height={height} mark="columns" signed empty={t("dv.empty.ledger")}
      series={[{ label: t("dv.netProfit"), tone: "main", value: (m) => m.net_profit }]} notes={noteTexts(t, notes, "company_expenses_excluded")}
    />
  );
}

export function CashCard({ source, cash }: { source: Source; cash: Cash | null | undefined }) {
  const { t } = useI18n();
  return (
    <TrendCard
      source={source} title={t("dv.cash.main")} sub={inMoney(t, "dv.postedPayments")} months={cash === null ? null : cash?.monthly} empty={t("dv.empty.payments")} mark="mirror"
      series={[
        { label: t("dv.moneyIn"), tone: "main", value: (m) => m.money_in },
        { label: t("dv.moneyOut"), tone: "compare", value: (m) => m.money_out },
        { label: t("dv.netCash"), tone: "strong", line: true, value: (m) => m.net },
      ]}
    />
  );
}

function AgesCard({ source, title, ages, base }: { source: Source; title: string; ages: Ages | null | undefined; base: ViewBase | null }) {
  const { t } = useI18n();
  const none = ages ? Number(ages.total) === 0 : false;
  const loose = ages?.unallocated_payments;
  return (
    <RankCard
      source={source} title={title} sub={ages ? t("dv.agesTotal", { v: moneyOf(t, ages.total) }) : inMoney(t, "dv.today")} nameTitle={t("dv.age")} expect={4} look="steps"
      empty={t("dv.empty.unpaid")} allZero={none}
      columns={[{ key: "count", title: t("dv.invoices"), format: "integer", numeric: true }]}
      rows={ages === null ? null : (ages?.ages ?? []).map((a) => ({ id: a.age, name: t("dv.age." + a.age), value: a.total, share: a.share, more: { count: String(a.count) } }))}
      notes={[...noteTexts(t, base?.notes, "age_not_overdue"), !!loose && Number(loose) !== 0 && t("dv.unallocated", { v: moneyOf(t, loose) })]}
    />
  );
}

/** Do we make money, does it come in, and who owes what? */
export function FinanceDashboard(props: ViewProps) {
  const { t } = useI18n();
  const { data: d, source } = useView("finance", props);
  const p = d?.profit;
  return (
    <>
      <KpiBand
        source={source} cells={4} label={t("a11y.kpis")}
        items={p ? [
          { label: t("dv.revenue"), figure: p.revenue, polarity: "up-good", months: spark(p.monthly, (m) => m.revenue) },
          { label: t("dv.cogs"), figure: p.cost_of_goods, months: spark(p.monthly, (m) => m.cost_of_goods) },
          { label: t("dv.expenses"), figure: p.expenses, polarity: "down-good", months: spark(p.monthly, (m) => m.expenses) },
          { label: t("dv.netProfit"), figure: p.net_profit, polarity: "up-good", months: spark(p.monthly, (m) => m.net_profit) },
        ] : []}
      />
      <div className="dash-row">
      <TrendCard
        source={source} title={t("dv.finance.main")} sub={inMoney(t, "dv.fromLedger")} months={p?.monthly} mark="stack" height={340} empty={t("dv.empty.ledger")}
        series={[
          { label: t("dv.revenue"), tone: "main", line: true, value: (m) => m.revenue },
          { label: t("dv.cogs"), tone: "strong", value: (m) => m.cost_of_goods },
          { label: t("dv.expenses"), tone: "compare", value: (m) => m.expenses },
        ]}
        notes={noteTexts(t, d?.notes, "company_expenses_excluded", "ledger_dates")}
      />
      </div>
      <div className="dash-row">
        <ProfitCard source={source} months={p?.monthly} notes={undefined} />
        <CashCard source={source} cash={d ? d.cash : undefined} />
      </div>
      <div className="dash-row">
        <AgesCard source={source} title={t("dv.receivables")} ages={d ? d.receivables : undefined} base={d} />
        <AgesCard source={source} title={t("dv.payables")} ages={d ? d.payables : undefined} base={d} />
      </div>
    </>
  );
}
