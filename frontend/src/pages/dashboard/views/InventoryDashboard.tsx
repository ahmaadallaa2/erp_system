import type { ReactNode } from "react";
import { Link } from "react-router";
import { formatValue } from "../../../components/charts/format";
import { can } from "../../../lib/access";
import { currencyLabel, intText } from "../../../lib/format";
import { useI18n } from "../../../lib/i18n";
import { isoDateText } from "../../invoices/lib/data";
import { Card } from "../components/Card";
import { KpiBand } from "../components/KpiBand";
import { RankCard } from "../components/RankCard";
import { TrendCard } from "../components/TrendCard";
import { stockLink } from "./links";
import { inMoney, moneyOf, noteTexts, shareRows, useView, type ViewProps } from "./parts";

const ROW = 51;

/** A short list of products with one figure or two: already a table, so it needs no other view. */
function ProductTable({ caption, head, rows }: { caption: string; head: string[]; rows: { key: string; cells: ReactNode[] }[] }) {
  return (
    <table className="dash-table">
      <caption className="sr-only">{caption}</caption>
      <thead><tr>{head.map((h, i) => <th key={h} scope="col" className={i > 0 ? "is-num" : undefined}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r) => <tr key={r.key}>{r.cells.map((c, i) => <td key={i} className={i > 0 ? "is-num" : undefined}>{c}</td>)}</tr>)}</tbody>
    </table>
  );
}

/** What moves, what must be reordered, and where does money sit still? */
export function InventoryDashboard(props: ViewProps) {
  const { t, lang } = useI18n();
  const { session, filters } = props;
  const { data: d, source } = useView("inventory", props);
  const seesMoves = can(session.user, "inventory.stock_transaction.view");
  const seesIdle = seesMoves || can(session.user, "sales.invoice.view");
  const seesCost = can(session.user, "inventory.cost.view");
  const today = inMoney(t, "dv.today");
  const name = (p: { sku: string | null; name: string }, under?: string) => {
    const to = stockLink(session, p);
    return (
      <span className="two-lines">
        {to ? <Link className="ref-link" to={to}><bdi>{p.name}</bdi></Link> : <bdi>{p.name}</bdi>}
        {under && <span className="two-lines__sub">{under}</span>}
      </span>
    );
  };
  const qty = (value: string, unit: string | null) => <><span className="num">{formatValue(value, "quantity")}</span>{unit && <span className="dash-table__unit"> <bdi>{unit}</bdi></span>}</>;
  return (
    <>
      <KpiBand
        source={source} cells={2 + Number(seesIdle) + Number(seesCost)} label={t("a11y.kpis")}
        items={d ? [
          ...(d.value ? [{ label: t("dv.stockValue"), figure: { value: d.value }, note: t("dv.stockValueNote") }] : []),
          { label: t("dv.items"), figure: { value: d.items }, count: true, note: t("dv.itemsNote") },
          { label: t("dv.lowStock"), figure: { value: d.low_stock.count }, count: true, note: t("dv.lowStockNote") },
          ...(d.not_sold ? [{ label: t("dv.notSold"), figure: { value: d.not_sold.count }, count: true, note: d.not_sold.value ? t("dv.notSoldNote", { v: moneyOf(t, d.not_sold.value) }) : undefined }] : []),
        ] : []}
      />
      {seesMoves && (
        <div className="dash-row">
        <TrendCard
          source={source} title={t("dv.stock.main")} sub={t("dv.postedMoves")} months={d ? d.monthly : undefined} height={300} quantity empty={t("dv.empty.moves")}
          series={[
            { label: t("dv.in"), tone: "main", value: (m) => m.quantity_in },
            { label: t("dv.out"), tone: "compare", value: (m) => m.quantity_out },
          ]}
          notes={noteTexts(t, d?.notes, "mixed_units")}
        />
        </div>
      )}
      <div className="dash-row">
        <Card
          source={source} title={t("dv.lowStockList")} sub={d ? t("dv.lowest", { n: d.low_stock.products.length, all: intText(d.low_stock.count) }) : t("dv.today")} height={10 * ROW + 37}
          empty={d?.low_stock.count === 0 && t("dv.empty.low")} notes={noteTexts(t, d?.notes, "no_reorder_points")}
          action={!filters.branch && <Link className="link-btn" to="/inventory?status=low">{t("dv.all")}<span className="sr-only">: {t("dv.lowStockList")}</span></Link>}
        >
          <ProductTable
            caption={t("dv.lowStockList")} head={[t("dv.product"), t("dv.left"), t("dv.reorder")]}
            rows={(d?.low_stock.products ?? []).map((p) => ({ key: p.id + p.warehouse_id, cells: [name(p, p.warehouse_name), qty(p.quantity, p.unit), <span className="num">{formatValue(p.reorder_point, "quantity")}</span>] }))}
          />
        </Card>
        {seesIdle && (
          <Card
            source={source} title={t("dv.notSoldList")} sub={d?.not_sold ? t(seesCost ? "dv.mostValue" : "dv.mostStock", { n: d.not_sold.products.length, all: intText(d.not_sold.count) }) : t("dv.today")} height={10 * ROW + 37}
            denied={d ? d.not_sold === null : false} empty={d?.not_sold?.count === 0 && t("dv.empty.idle")}
          >
            <ProductTable
              caption={t("dv.notSoldList")} head={[t("dv.product"), t("dv.left"), ...(seesCost ? [t("dv.valueCur", { cur: currencyLabel(t) })] : [])]}
              rows={(d?.not_sold?.products ?? []).map((p) => ({ key: p.id, cells: [name(p, p.last_sale ? t("dv.lastSale", { d: isoDateText(p.last_sale, lang) }) : t("dv.neverSold")), qty(p.quantity, p.unit), ...(p.value ? [<span className="num">{formatValue(p.value, "currency")}</span>] : [])] }))}
            />
          </Card>
        )}
      </div>
      {seesCost && <div className="dash-row">
        <RankCard source={source} title={t("dv.valueByWarehouse")} sub={today} nameTitle={t("dv.warehouse")} expect={5} look="parts" empty={t("dv.empty.stock")} rows={d && shareRows(t, d.warehouses ?? [])} />
        <RankCard source={source} title={t("dv.valueByCategory")} sub={today} nameTitle={t("dv.category")} expect={5} look="parts" empty={t("dv.empty.stock")} rows={d && shareRows(t, d.categories ?? [])} />
      </div>}
    </>
  );
}
