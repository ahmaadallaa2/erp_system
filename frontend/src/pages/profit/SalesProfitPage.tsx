import { useCallback, useMemo } from "react";
import { Link } from "react-router";
import { useReps } from "../../components/documents/RepField";
import { Select } from "../../components/Select";
import { nextSort } from "../../components/SortHeader";
import { TabList, tabPanelId } from "../../components/TabList";
import { orBlank } from "../../components/ui/badges";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { DateRange, NO_RANGE } from "../../components/ui/DateRange";
import { PageShell } from "../../components/ui/PageShell";
import { SearchBox } from "../../components/ui/SearchBox";
import { can } from "../../lib/access";
import { decimalText, quantityText, toCents } from "../../lib/decimal";
import { useFilter, useRange, useSort } from "../../lib/filters";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { apiPage, everyPage, useSettled } from "../../lib/paged";
import type { Session } from "../../lib/session";
import { useListState, usePagedList } from "../../lib/useList";
import { useRemote } from "../../lib/useRemote";
import { isoDateText } from "../invoices/lib/data";
import { GROUPS, LINES_PATH, PROFIT_PATH, VIEWS, type Group, type ProfitLine, type ProfitPage, type ProfitRow, type View } from "./profit";

const NONE: ProfitPage | null = null;
/** The server works the whole report out for each page, so a file asks for large ones. */
const WHOLE = 5000;
const loses = (amount: string) => toCents(amount) < 0n;

/** The name of a file and of a printed sheet says which days it is about. */
const titleOf = (title: string, { from, to }: { from: string; to: string }, lang: "ar" | "en") => (from && to ? `${title} ${isoDateText(from, lang)} – ${isoDateText(to, lang)}` : title);

/** What sales earned: by product, invoice, customer..., from the cost each sale had. */
export function SalesProfitPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const [view, setView] = useFilter<View>("view", "report", VIEWS);
  const [range, setRange] = useRange();
  const [rep, setRep] = useFilter("rep");
  const reps = useReps(session);
  const filters = useMemo(() => ({ start_date: range.from || undefined, end_date: range.to || undefined, sales_rep: rep || undefined }), [range, rep]);
  const tabs = <div className="sales-tabs"><TabList id="profit" label={t("nav.profit")} tabs={VIEWS.map((id) => ({ id, label: t("profit.v." + id) }))} value={view} onChange={setView} /></div>;
  const more = (period: { from: string; to: string }) => (
    <>
      {reps.length > 0 && <Select value={rep} label={t("rep.one") + ":"} options={[{ value: "", label: t("sales.all") }, ...reps.map((r) => ({ value: r.id, label: r.name }))]} onChange={setRep} />}
      <DateRange value={period} onChange={setRange} />
    </>
  );
  const clear = () => {
    setRange(NO_RANGE);
    setRep("");
  };
  const shared = { session, filters, tabs, more, clear, range, filtered: rep !== "" || range.from !== "" || range.to !== "" };
  return (
    <PageShell session={session} active="profit" title={t("nav.profit")}>
      <p className="sales-intro__sub">{t("profit.sub")}</p>
      {view === "report" ? <Report {...shared} /> : <Lines key={view} view={view} {...shared} />}
    </PageShell>
  );
}

interface ViewProps {
  session: Session;
  filters: Record<string, string | undefined>;
  tabs: React.ReactNode;
  more: (period: { from: string; to: string }) => React.ReactNode;
  clear: () => void;
  range: { from: string; to: string };
  filtered: boolean;
}

function Report({ session, filters, tabs, more, clear, range, filtered }: ViewProps) {
  const { t, lang } = useI18n();
  const list = useListState();
  const [by, setBy] = useFilter<Group>("by", "product", GROUPS);
  const inTime = by === "invoice" || by === "month";
  const [sort, setSort] = useSort(inTime ? "date" : "profit", "desc");
  const search = useSettled(list.query);
  const params = useMemo(() => ({ ...filters, by, ordering: (sort.dir === "desc" ? "-" : "") + sort.key }), [filters, by, sort]);
  const load = useCallback(() => apiPage<ProfitRow>(PROFIT_PATH, "", { ...params, search: search.trim() }, list.page) as Promise<ProfitPage>, [params, search, list.page]);
  const { data, ...remote } = useRemote<ProfitPage | null>(load, NONE, true);
  const cur = currencyLabel(t);
  // What is on the page belongs to the dates above it, or is not there.
  const now = remote.status === "error" ? null : data;
  const totals = now?.totals;
  const period = { from: range.from || now?.start_date || "", to: range.to || now?.end_date || "" };

  const nameOf = (r: ProfitRow) => (by === "month" ? r.date.slice(0, 7) : r.name || t(by === "rep" ? "rep.none" : "profit.none"));
  const href = (r: ProfitRow) => {
    if (!r.id) return null;
    if (by === "invoice") return can(session.user, "sales.invoice.view") ? `/sales/${r.id}` : null;
    if (by === "customer") return can(session.user, "partners.statement.view") ? `/partners/${r.id}/statement` : null;
    return null;
  };
  const money = (value: string) => <span className={"num" + (loses(value) ? " warn-text" : "")} dir="ltr">{decimalText(value)}</span>;
  const amount = (key: "sales" | "cost" | "profit" | "sales_without_cost", extra?: Partial<Column<ProfitRow>>): Column<ProfitRow> => ({
    key, header: `${t("profit.c." + key)} (${cur})`, width: 150, end: true, sort: key, cell: (r) => (key === "sales_without_cost" && toCents(r[key]) === 0n ? orBlank("") : money(r[key])), ...extra,
  });
  const columns: Column<ProfitRow>[] = [
    {
      key: "name", header: t("profit.by." + by), sort: by === "month" ? "date" : "name", text: by === "month" || by === "invoice" ? undefined : nameOf,
      cell: (r) => { const to = href(r); const name = by === "month" || by === "invoice" ? <span className="num" dir="ltr">{nameOf(r)}</span> : <bdi>{nameOf(r)}</bdi>; return to ? <Link className="row-link" to={to}>{name}</Link> : name; },
    },
    ...(by === "invoice" ? [{ key: "date", header: t("sales.c.date"), width: 140, sort: "date", cell: (r: ProfitRow) => isoDateText(r.date, lang) }, { key: "code", header: t("doc.customer"), text: (r: ProfitRow) => r.code, cell: (r: ProfitRow) => r.code }] : []),
    ...(by === "product" ? [{ key: "code", header: t("ui.code"), width: 130, cell: (r: ProfitRow) => <span className="num">{r.code}</span> }, { key: "quantity", header: t("sales.dlg.c.qty"), width: 110, end: true, cell: (r: ProfitRow) => <span className="num">{quantityText(r.quantity)}</span> }] : []),
    amount("sales"),
    amount("cost"),
    amount("profit"),
    { key: "margin", header: t("profit.c.margin"), width: 110, end: true, sort: "margin", out: (r) => (r.margin ? r.margin + "%" : ""), cell: (r) => orBlank(r.margin && <span className={"num" + (loses(r.margin + "0") ? " warn-text" : "")} dir="ltr">{r.margin}%</span>) },
    amount("sales_without_cost"),
  ];

  return (
    <>
      {tabs}
      {totals && (
        <dl className="facts facts--page">
          <div><dt>{t("profit.c.sales")}</dt><dd>{money(totals.sales)} {cur}</dd></div>
          <div><dt>{t("profit.c.cost")}</dt><dd>{money(totals.cost)} {cur}</dd></div>
          <div><dt>{t("profit.c.profit")}</dt><dd>{money(totals.profit)} {cur}</dd></div>
          <div><dt>{t("profit.c.margin")}</dt><dd>{totals.margin === null ? orBlank("") : <span className="num" dir="ltr">{totals.margin}%</span>}</dd></div>
          <div><dt>{t("profit.c.sales_without_cost")}</dt><dd>{money(totals.sales_without_cost)} {cur}</dd></div>
        </dl>
      )}
      {totals && toCents(totals.sales_without_cost) > 0n && <p className="note">{t("profit.withoutCost")}</p>}
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t("profit.search")} />
        <Select value={by} label={t("profit.by") + ":"} options={GROUPS.map((g) => ({ value: g, label: t("profit.by." + g) }))} onChange={(g) => setBy(g as Group)} />
        {more(period)}
      </div>
      <div role="tabpanel" id={tabPanelId("profit")} aria-labelledby="profit-tab-report">
        <DataTable
          {...remote}
          rows={data?.results ?? []}
          total={data?.count ?? 0}
          every={() => everyPage<ProfitRow>(PROFIT_PATH, { ...params, search: search.trim() }, WHOLE)}
          label={titleOf(t("nav.profit"), period, lang)}
          columns={columns}
          rowKey={(r) => r.id ?? "none"}
          page={list.page}
          onPage={list.setPage}
          retry={remote.reload}
          filtered={list.query !== "" || filtered}
          onClear={() => { list.setQuery(""); clear(); }}
          sort={sort}
          onSort={(key) => setSort((s) => nextSort(s, key, key === "name" ? "asc" : "desc"))}
          empty={{ title: t("profit.empty.title"), body: t("profit.empty.body") }}
        />
      </div>
      {now?.ledger && <Ledger page={now} />}
    </>
  );
}

/** The report beside the ledger, with what explains the difference. */
function Ledger({ page }: { page: ProfitPage }) {
  const { t } = useI18n();
  const cur = currencyLabel(t);
  const { sales, cost } = page.ledger!;
  const wrong = [sales, cost].some((x) => toCents(x.difference) !== 0n);
  const rows = (["report", "other_days", "other_entries", "ledger", ...(wrong ? (["difference"] as const) : [])] as const).filter((key) => key === "report" || key === "ledger" || [sales, cost].some((x) => toCents(x[key]) !== 0n));
  return (
    <section className="panel">
      <h2 className="panel__title">{t("profit.ledger")}</h2>
      <p className={wrong ? "alert" : "note"} role={wrong ? "alert" : undefined}>{t(wrong ? "profit.ledger.wrong" : "profit.ledger.ok")}</p>
      <div className="lines lines--read">
        <table aria-label={t("profit.ledger")}>
          <thead><tr><th scope="col">{t("profit.ledger.from")}</th><th scope="col" className="num-col lines__total">{t("profit.c.sales")} ({cur})</th><th scope="col" className="num-col lines__total">{t("profit.c.cost")} ({cur})</th></tr></thead>
          <tbody>
            {rows.map((key) => (
              <tr key={key}>
                <th scope="row">{t("profit.ledger." + key)}</th>
                <td data-label={t("profit.c.sales")} className="num-col"><span className="num" dir="ltr">{decimalText(sales[key])}</span></td>
                <td data-label={t("profit.c.cost")} className="num-col"><span className="num" dir="ltr">{decimalText(cost[key])}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Lines that need a look: sold at or below cost, or without a known cost. */
function Lines({ session, view, filters, tabs, more, clear, range, filtered }: ViewProps & { view: Exclude<View, "report"> }) {
  const { t, lang } = useI18n();
  const list = useListState();
  const priced = view === "below_cost";
  const [sort, setSort] = useSort(priced ? "profit" : "date", priced ? "asc" : "desc");
  const params = useMemo(() => ({ ...filters, problem: view, ordering: (sort.dir === "desc" ? "-" : "") + sort.key }), [filters, view, sort]);
  const data = usePagedList<ProfitLine>(LINES_PATH, params, list);
  const dates = data.answer as unknown as { start_date?: string; end_date?: string };
  const period = { from: range.from || dates.start_date || "", to: range.to || dates.end_date || "" };
  const cur = currencyLabel(t);
  const opens = can(session.user, "sales.invoice.view");
  const money = (value: string) => <span className={"num" + (loses(value) ? " warn-text" : "")} dir="ltr">{decimalText(value)}</span>;
  const columns: Column<ProfitLine>[] = [
    { key: "number", header: t("sales.c.no"), width: 150, sort: "number", cell: (r) => (opens ? <Link className="row-link" to={"/sales/" + r.invoice}><span className="num">{r.number}</span></Link> : <span className="num">{r.number}</span>) },
    { key: "date", header: t("sales.c.date"), width: 140, sort: "date", cell: (r) => isoDateText(r.date, lang) },
    { key: "product", header: t("sales.dlg.c.product"), text: (r) => r.product_name, cell: (r) => r.product_name },
    { key: "sku", header: t("ui.code"), width: 130, extra: true, cell: (r) => <span className="num">{r.sku}</span> },
    { key: "customer", header: t("doc.customer"), text: (r) => r.customer_name, cell: (r) => r.customer_name },
    { key: "quantity", header: t("sales.dlg.c.qty"), width: 100, end: true, cell: (r) => <span className="num">{quantityText(r.quantity)}</span> },
    { key: "price", header: `${t("profit.c.unitPrice")} (${cur})`, width: 140, end: true, cell: (r) => money(r.unit_price) },
    ...(priced ? [{ key: "cost", header: `${t("profit.c.unitCost")} (${cur})`, width: 140, end: true, cell: (r: ProfitLine) => orBlank(r.unit_cost && money(r.unit_cost)) }] : []),
    { key: "sales", header: `${t("profit.c.sales")} (${cur})`, width: 140, end: true, sort: "sales", cell: (r) => money(r.sales) },
    ...(priced ? [{ key: "profit", header: `${t("profit.c.profit")} (${cur})`, width: 140, end: true, sort: "profit", cell: (r: ProfitLine) => orBlank(r.profit && money(r.profit)) }] : []),
  ];
  return (
    <>
      {tabs}
      <p className="note">{t("profit.lines." + view)}</p>
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t("profit.search.lines")} />
        {more(period)}
      </div>
      <div role="tabpanel" id={tabPanelId("profit")} aria-labelledby={"profit-tab-" + view}>
        <DataTable
          {...data}
          every={() => everyPage<ProfitLine>(LINES_PATH, { ...params, search: list.query.trim() }, WHOLE)}
          label={titleOf(t("profit.v." + view), period, lang)}
          columns={columns}
          rowKey={(r) => r.id}
          page={list.page}
          onPage={list.setPage}
          retry={data.reload}
          filtered={list.query !== "" || filtered}
          onClear={() => { list.setQuery(""); clear(); }}
          sort={sort}
          onSort={(key) => setSort((s) => nextSort(s, key, key === "number" ? "asc" : "desc"))}
          empty={{ title: t("profit.lines.empty"), body: t("profit.lines.empty.body") }}
        />
      </div>
    </>
  );
}
