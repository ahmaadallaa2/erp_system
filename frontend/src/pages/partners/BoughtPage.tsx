import { useCallback, useMemo } from "react";
import { Link, useParams } from "react-router";
import { NoAccessPage } from "../../components/NoAccessPage";
import { nextSort } from "../../components/SortHeader";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { PageShell } from "../../components/ui/PageShell";
import { SearchBox } from "../../components/ui/SearchBox";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { decimalText, quantityText } from "../../lib/decimal";
import { useSort } from "../../lib/filters";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { useListState, usePagedList } from "../../lib/useList";
import { useRemote } from "../../lib/useRemote";
import { isoDateText } from "../invoices/lib/data";
import type { Bought, Partner } from "./partner";

/** What a customer bought, with the last price and the last day of each product. */
export function BoughtPage({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  const { id = "" } = useParams();
  const reads = can(session.user, "sales.invoice.view");
  const cur = currencyLabel(t);
  const list = useListState();
  const [sort, setSort] = useSort("last_date", "desc");
  const { data: partner } = useRemote<Partner | null>(useCallback(() => (reads ? api.get<Partner>(`/partners/partners/${id}/`) : Promise.resolve(null)), [id, reads]), null);
  const data = usePagedList<Bought>(`/partners/partners/${id}/bought/`, useMemo(() => ({ ordering: (sort.dir === "desc" ? "-" : "") + sort.key }), [sort]), list);
  if (!reads) return <NoAccessPage session={session} active="partners" />;
  const columns: Column<Bought>[] = [
    { key: "name", header: t("sales.dlg.c.product"), sort: "name", text: (r) => r.name, cell: (r) => r.name },
    { key: "code", header: t("ui.code"), width: 130, cell: (r) => <span className="num">{r.sku}</span> },
    { key: "last_date", header: t("bought.date"), width: 150, sort: "last_date", cell: (r) => <span className="cell-date">{isoDateText(r.last_date, lang)}</span> },
    { key: "invoice", header: t("bought.invoice"), width: 150, cell: (r) => <Link className="ref-link num" to={`/sales/${r.last_invoice}`}>{r.last_number}</Link> },
    { key: "unit", header: t("products.unit"), width: 110, cell: (r) => <bdi>{r.last_unit}</bdi> },
    { key: "last_price", header: `${t("bought.price")} (${cur})`, width: 150, end: true, sort: "last_price", cell: (r) => <strong className="num">{decimalText(r.last_price)}</strong> },
    { key: "off", header: t("bought.off"), extra: true, end: true, cell: (r) => <span className="num">{quantityText(r.last_discount)}%</span> },
    { key: "quantity", header: t("bought.quantity"), width: 150, end: true, sort: "quantity", cell: (r) => <span className="num">{quantityText(r.quantity)}</span> },
    { key: "total", header: `${t("bought.total")} (${cur})`, width: 170, end: true, sort: "total", cell: (r) => <span className="num">{decimalText(r.total)}</span> },
  ];
  const title = partner ? t("bought.of", { name: partner.name }) : t("bought.title");
  return (
    <PageShell session={session} active="partners" title={title} back={{ to: "/partners", label: t("nav.partners") }}>
      <p className="sales-intro__sub">{t("bought.sub")}</p>
      <div className="sales-filters"><SearchBox value={list.query} onChange={list.setQuery} label={t("products.search")} /></div>
      <DataTable {...data} label={title} columns={columns} rowKey={(r) => r.product} page={list.page} onPage={list.setPage} retry={data.reload} filtered={list.query !== ""} onClear={() => list.setQuery("")} sort={sort} onSort={(key) => setSort((s) => nextSort(s, key, key === "name" ? "asc" : "desc"))} empty={{ title: t("bought.empty.title"), body: t("bought.empty.body") }} />
    </PageShell>
  );
}
