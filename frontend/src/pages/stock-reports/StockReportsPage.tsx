import { useCallback, useMemo } from "react";
import { Select } from "../../components/Select";
import { nextSort } from "../../components/SortHeader";
import { TabList, tabPanelId } from "../../components/TabList";
import { orBlank } from "../../components/ui/badges";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { PageShell } from "../../components/ui/PageShell";
import { SearchBox } from "../../components/ui/SearchBox";
import { can } from "../../lib/access";
import { decimalText, quantityText } from "../../lib/decimal";
import { useFilter, useSort } from "../../lib/filters";
import { currencyLabel, intText } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { refList, type Warehouse } from "../../lib/refData";
import type { Session } from "../../lib/session";
import { useListState, usePagedList } from "../../lib/useList";
import { useRemote } from "../../lib/useRemote";
import { serverDay } from "../dashboard/viewsApi";
import { isoDateText } from "../invoices/lib/data";

const TABS = ["stock-age", "not-sold", "over-maximum", "stock-at", "differences"] as const;
type Tab = (typeof TABS)[number];
const FIRST: Record<Tab, [string, "asc" | "desc"]> = { "stock-age": ["older", "desc"], "not-sold": ["last_sale", "asc"], "over-maximum": ["excess", "desc"], "stock-at": ["name", "asc"], differences: ["difference", "desc"] };
const DAYS = ["30", "60", "90", "180", "365"] as const;
const AGES = ["d30", "d60", "d90", "d180", "older"] as const;

/** One product in one warehouse. What each report adds is there only in that report. */
interface Row extends Partial<Record<(typeof AGES)[number] | "maximum" | "excess" | "moved" | "difference", string>> {
  product: string;
  name: string;
  sku: string;
  unit: string;
  warehouse: string;
  warehouse_name: string;
  quantity: string;
  oldest?: string | null;
  last_sale?: string | null;
  last_receipt?: string | null;
  idle_days?: number | null;
  /** Null for a user who may not see cost. */
  value?: string | null;
  old_value?: string | null;
}

/** Reports on the stock, one in each tab. */
export function StockReportsPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const tabs = TABS.filter((id) => id !== "differences" || can(session.user, "inventory.stock_transaction.view"));
  const [tab, setTab] = useFilter<Tab>("tab", "stock-age", tabs);
  return (
    <PageShell session={session} active="stockReports" title={t("nav.stockReports")}>
      <p className="sales-intro__sub">{t("strep." + tab + ".sub")}</p>
      <div className="sales-tabs sales-tabs--first"><TabList id="strep" label={t("nav.stockReports")} tabs={tabs.map((id) => ({ id, label: t("strep." + id) }))} value={tab} onChange={setTab} /></div>
      <div role="tabpanel" id={tabPanelId("strep")} aria-labelledby={"strep-tab-" + tab}><Report key={tab} session={session} tab={tab} /></div>
    </PageShell>
  );
}

function Report({ session, tab }: { session: Session; tab: Tab }) {
  const { t, lang } = useI18n();
  const cur = currencyLabel(t);
  const list = useListState();
  const [warehouse, setWarehouse] = useFilter("warehouse");
  const [date, setDate] = useFilter("date", serverDay());
  const [days, setDays] = useFilter<(typeof DAYS)[number]>("days", "90", DAYS);
  const [sort, setSort] = useSort(...FIRST[tab]);
  const { data: warehouses } = useRemote<Warehouse[]>(useCallback(() => refList("warehouses"), []), []);
  const params = useMemo(
    () => ({ warehouse: warehouse || undefined, date: tab === "stock-at" ? date : undefined, days: tab === "not-sold" ? days : undefined, ordering: (sort.dir === "desc" ? "-" : "") + sort.key }),
    [tab, warehouse, date, days, sort]
  );
  const data = usePagedList<Row>(`/inventory/reports/${tab}/`, params, list);

  const count = (key: keyof Row, header: string, more: Partial<Column<Row>> = {}): Column<Row> => ({ key, header, width: 130, end: true, cell: (r) => <span className="num" dir="ltr">{quantityText(String(r[key] ?? "0"))}</span>, ...more });
  const amount = (key: "value" | "old_value", header: string): Column<Row>[] => (can(session.user, "inventory.cost.view") ? [{ key, header: `${header} (${cur})`, width: 160, end: true, sort: key, cell: (r) => <span className="num">{decimalText(r[key] ?? "0")}</span> }] : []);
  const day = (key: "oldest" | "last_sale" | "last_receipt", header: string, none: string): Column<Row> => ({ key, header, width: 170, sort: key === "last_receipt" ? undefined : key, cell: (r) => { const value = r[key]; return value ? <span className="cell-date">{isoDateText(value, lang)}</span> : t(none); } });
  const own: Record<Tab, Column<Row>[]> = {
    "stock-age": [...AGES.map((age) => count(age, t("strep.age." + age), { width: 105, sort: age === "older" ? age : undefined })), day("oldest", t("strep.oldest"), "strep.unknown"), ...amount("value", t("strep.value")), ...amount("old_value", t("strep.oldValue")).map((c) => ({ ...c, extra: true }))],
    "not-sold": [day("last_sale", t("strep.lastSale"), "strep.never"), day("last_receipt", t("strep.lastReceipt"), "strep.unknown"), { key: "idle_days", header: t("strep.idle"), width: 130, end: true, sort: "idle_days", cell: (r) => orBlank(r.idle_days != null && <span className="num">{intText(r.idle_days)}</span>) }, ...amount("value", t("strep.value"))],
    "over-maximum": [count("maximum", t("products.maximum")), count("excess", t("strep.excess"), { sort: "excess" }), ...amount("value", t("strep.excessValue"))],
    "stock-at": [],
    differences: [count("moved", t("strep.moved"), { width: 160 }), count("difference", t("strep.difference"), { sort: "difference" })],
  };
  const columns: Column<Row>[] = [
    { key: "name", header: t("sales.dlg.c.product"), sort: "name", text: (r) => r.name, cell: (r) => r.name },
    { key: "code", header: t("ui.code"), width: 130, extra: tab === "stock-age", cell: (r) => <span className="num">{r.sku}</span> },
    { key: "warehouse", header: t("inv.c.branch"), width: 170, sort: "warehouse_name", cell: (r) => <bdi>{r.warehouse_name}</bdi> },
    { key: "quantity", header: t("inv.c.qty"), width: 150, end: true, sort: "quantity", out: (r) => quantityText(r.quantity), cell: (r) => <span><span className="num" dir="ltr">{quantityText(r.quantity)}</span> <bdi>{r.unit}</bdi></span> },
    ...own[tab],
  ];
  const clear = () => { list.setQuery(""); setWarehouse(""); };
  return (
    <>
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t("strep.search")} />
        {warehouses.length > 1 && <Select value={warehouse} label={t("inv.branch")} options={[{ value: "", label: t("sales.all") }, ...warehouses.map((w) => ({ value: w.id, label: w.name }))]} onChange={setWarehouse} />}
        {tab === "stock-at" && <span className="date-range is-set"><label>{t("strep.day")} <input type="date" dir="ltr" value={date} max={serverDay()} onChange={(e) => e.target.value && setDate(e.target.value)} /></label></span>}
        {tab === "not-sold" && <Select value={days} label={t("strep.since")} options={DAYS.map((n) => ({ value: n, label: t("strep.days", { n }) }))} onChange={(n) => setDays(n as typeof days)} />}
      </div>
      <DataTable
        {...data}
        label={t("strep." + tab) + (tab === "stock-at" ? ` ${isoDateText(date, lang)}` : tab === "not-sold" ? ` (${t("strep.days", { n: days })})` : "")}
        columns={columns}
        rowKey={(r) => r.product + r.warehouse}
        page={list.page}
        onPage={list.setPage}
        retry={data.reload}
        filtered={list.query !== "" || warehouse !== ""}
        onClear={clear}
        sort={sort}
        onSort={(key) => setSort((s) => nextSort(s, key, key === "name" || key === "warehouse_name" ? "asc" : "desc"))}
        empty={{ title: t("strep." + tab + ".empty"), body: t("strep." + tab + ".empty.body") }}
      />
    </>
  );
}
