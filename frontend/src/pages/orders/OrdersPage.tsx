import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { NoAccessPage } from "../../components/NoAccessPage";
import { nextSort, type SortState } from "../../components/SortHeader";
import { TabList, tabPanelId } from "../../components/TabList";
import { orBlank } from "../../components/ui/badges";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { PageShell } from "../../components/ui/PageShell";
import { SearchBox } from "../../components/ui/SearchBox";
import { can } from "../../lib/access";
import { decimalText } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { useListState, usePagedList } from "../../lib/useList";
import { PlusIcon } from "../invoices/components/icons";
import { isoDateText } from "../invoices/lib/data";
import { SIDE } from "../invoices/lib/invoice";
import type { InvoiceKind } from "../invoices/lib/kind";
import { ORDER_TABS, ORDERS_PATH, type OrderRow } from "./order";
import { OrderBadge } from "./OrderBadge";

export function OrdersPage({ session }: { session: Session }) {
  const [url] = useSearchParams();
  const kind: InvoiceKind = url.get("kind") === "purchases" ? "purchases" : "sales";
  if (!can(session.user, `${kind}.order.view`)) return <NoAccessPage session={session} active="orders" />;
  return <OrderList key={kind} session={session} kind={kind} />;
}

function OrderList({ session, kind }: { session: Session; kind: InvoiceKind }) {
  const { t, lang } = useI18n();
  const [url, setUrl] = useSearchParams();
  const tab = ORDER_TABS.find((x) => x === url.get("tab")) ?? "all";
  const list = useListState(url.get("q") ?? "");
  const [sort, setSort] = useState<SortState<string>>({ key: "date", dir: "desc" });
  const params = useMemo(() => ({ kind, state: tab === "all" ? undefined : tab, ordering: (sort.dir === "desc" ? "-" : "") + sort.key }), [kind, tab, sort]);
  const data = usePagedList<OrderRow>(ORDERS_PATH, params, list);
  const pick = (id: string) => {
    list.setPage(1);
    setUrl(id === "all" ? { kind } : { kind, tab: id }, { replace: true });
  };
  const add = can(session.user, `${kind}.order.create`) && <Link className="btn btn--primary btn--new" to={"/orders/new?kind=" + kind}><PlusIcon />{t("ord.new." + kind)}</Link>;
  const columns: Column<OrderRow>[] = [
    { key: "no", header: t("ord.no"), width: 130, sort: "number", cell: (o) => <Link className="row-link" to={"/orders/" + o.id}><span className="num">{o.number}</span></Link> },
    { key: "date", header: t("sales.c.date"), width: 150, sort: "date", cell: (o) => isoDateText(o.date, lang) },
    { key: "partner", header: t("doc." + SIDE[kind].side), text: (o) => o.partner_name, cell: (o) => o.partner_name },
    { key: "until", header: t("ord.until." + kind), width: 160, sort: "until", cell: (o) => orBlank(o.until && isoDateText(o.until, lang)) },
    { key: "branch", header: t("ui.branch"), width: 150, cell: (o) => <bdi>{o.branch_name}</bdi> },
    { key: "total", header: `${t("sales.c.total")} (${currencyLabel(t)})`, width: 150, end: true, sort: "total", cell: (o) => <span className="num">{decimalText(o.total_amount)}</span> },
    { key: "status", header: t("sales.c.status"), width: 160, cell: (o) => <OrderBadge order={o} /> },
  ];
  return (
    <PageShell session={session} active="orders" title={t("nav.orders." + kind)}>
      <div className="sales-intro">
        <p className="sales-intro__sub">{t("ord.sub." + kind)}</p>
        {add}
      </div>
      <div className="sales-tabs">
        <TabList id="orders" label={t("sales.c.status")} tabs={ORDER_TABS.map((id) => ({ id, label: t(id === "all" ? "sales.all" : `ord.tab.${kind}.${id}`) }))} value={tab} onChange={pick} />
      </div>
      <div className="sales-filters"><SearchBox value={list.query} onChange={list.setQuery} label={t("ord.search." + kind)} /></div>
      <div role="tabpanel" id={tabPanelId("orders")} aria-labelledby={"orders-tab-" + tab}>
        <DataTable
          {...data}
          label={t("nav.orders." + kind)}
          columns={columns}
          rowKey={(o) => o.id}
          page={list.page}
          onPage={list.setPage}
          retry={data.reload}
          filtered={list.query !== "" || tab !== "all"}
          onClear={() => { list.setQuery(""); pick("all"); }}
          empty={{ title: t("ord.empty.title." + kind), body: t("ord.empty.body." + kind), action: add || undefined }}
          sort={sort}
          onSort={(key) => { setSort((s) => nextSort(s, key, "desc")); list.setPage(1); }}
        />
      </div>
    </PageShell>
  );
}
