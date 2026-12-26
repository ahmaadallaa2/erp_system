import { useI18n } from "../../../lib/i18n";
import { KpiBand } from "../components/KpiBand";
import { RankCard } from "../components/RankCard";
import { TrendCard } from "../components/TrendCard";
import { invoiceLinks } from "./links";
import { inMoney, noteTexts, shareRows, spark, useProductRows, useView, type ViewProps } from "./parts";

/** How are sales going, against last year, and who and what brings them in? */
export function SalesDashboard(props: ViewProps) {
  const { t } = useI18n();
  const { session, filters } = props;
  const { data: d, source } = useView("sales", props);
  const products = useProductRows(session);
  const links = invoiceLinks("sales", filters, session, d);
  const posted = inMoney(t, "dv.postedInvoices");
  return (
    <>
      <KpiBand
        source={source} cells={4} label={t("a11y.kpis")}
        items={d ? [
          { label: t("dv.revenue"), figure: d.revenue, polarity: "up-good", months: spark(d.monthly, (m) => m.total) },
          { label: t("dv.invoices"), figure: d.invoice_count, count: true, polarity: "up-good", months: spark(d.monthly, (m) => String(m.count)) },
          { label: t("dv.average"), figure: d.average_invoice, polarity: "up-good" },
          { label: t("dv.unpaidSales"), figure: { value: d.unpaid }, note: t("dv.unpaidNote") },
        ] : []}
      />
      <TrendCard
        source={source} title={t("dv.sales.main")} sub={posted} months={d?.monthly} height={320} empty={t("dv.empty.sales")} href={links.month}
        series={[
          { label: t("dv.thisPeriod"), tone: "main", value: (m) => m.total },
          { label: t("dv.yearEarlier"), tone: "compare", value: (m) => m.year_earlier },
        ]}
        extra={{ title: t("dv.invoices"), value: (m) => String(m.count) }}
      />
      <div className="dash-row">
        <RankCard
          source={source} title={t("dv.topCustomers")} sub={posted} nameTitle={t("dv.customer")} expect={10} empty={t("dv.empty.sales")}
          columns={[{ key: "count", title: t("dv.invoices"), format: "integer", numeric: true }]}
          rows={d?.top_customers.map((c) => ({ id: c.id, name: c.name ?? "", value: c.total, share: c.share, href: links.party(c.id), more: { count: String(c.count) } }))}
        />
        <RankCard source={source} title={t("dv.topProducts")} sub={posted} nameTitle={t("dv.product")} expect={10} empty={t("dv.empty.sales")} columns={products.columns} rows={products.rows(d?.top_products)} notes={noteTexts(t, d?.notes, "no_product_profit")} />
      </div>
      <div className="dash-row">
        <RankCard source={source} title={t("dv.salesByCategory")} sub={posted} nameTitle={t("dv.category")} expect={6} empty={t("dv.empty.sales")} rows={shareRows(t, d?.categories)} />
        {(!d || d.branches.length > 1) && filters.wholeCompany && !filters.branch && (
          <RankCard source={source} title={t("dv.salesByBranch")} sub={posted} nameTitle={t("dv.branchName")} expect={6} empty={t("dv.empty.sales")} allZero={Number(d?.revenue.value) === 0} rows={shareRows(t, d?.branches, (id) => filters.hrefWith({ branch: id }))} />
        )}
      </div>
    </>
  );
}
