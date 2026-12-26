import { useI18n } from "../../../lib/i18n";
import { KpiBand } from "../components/KpiBand";
import { RankCard } from "../components/RankCard";
import { TrendCard } from "../components/TrendCard";
import { invoiceLinks } from "./links";
import { inMoney, spark, useProductRows, useView, type ViewProps } from "./parts";

/** How much do we buy, from whom, and what? */
export function PurchasesDashboard(props: ViewProps) {
  const { t } = useI18n();
  const { session, filters } = props;
  const { data: d, source } = useView("purchases", props);
  const products = useProductRows(session);
  const links = invoiceLinks("purchases", filters, session, d);
  const posted = inMoney(t, "dv.postedInvoices");
  return (
    <>
      <KpiBand
        source={source} cells={5} label={t("a11y.kpis")}
        items={d ? [
          { label: t("dv.purchases"), figure: d.total, months: spark(d.monthly, (m) => m.total) },
          { label: t("dv.invoices"), figure: d.invoice_count, count: true, months: spark(d.monthly, (m) => String(m.count)) },
          { label: t("dv.average"), figure: d.average_invoice },
          { label: t("dv.shipping"), figure: d.shipping, polarity: "down-good" },
          { label: t("dv.clearance"), figure: d.clearance, polarity: "down-good" },
        ] : []}
      />
      <TrendCard
        source={source} title={t("dv.purchases.main")} sub={posted} months={d?.monthly} height={320} empty={t("dv.empty.purchases")} href={links.month}
        series={[{ label: t("dv.purchases"), tone: "main", value: (m) => m.total }]}
        extra={{ title: t("dv.invoices"), value: (m) => String(m.count) }}
      />
      <div className="dash-row">
        <RankCard
          source={source} title={t("dv.topSuppliers")} sub={posted} nameTitle={t("dv.supplier")} expect={10} empty={t("dv.empty.purchases")}
          columns={[{ key: "count", title: t("dv.invoices"), format: "integer", numeric: true }]}
          rows={d?.top_suppliers.map((c) => ({ id: c.id, name: c.name ?? "", value: c.total, share: c.share, href: links.party(c.id), more: { count: String(c.count) } }))}
        />
        <RankCard source={source} title={t("dv.topBought")} sub={inMoney(t, "dv.goodsOnly")} nameTitle={t("dv.product")} expect={10} empty={t("dv.empty.purchases")} columns={products.columns} rows={products.rows(d?.top_products)} />
      </div>
    </>
  );
}
