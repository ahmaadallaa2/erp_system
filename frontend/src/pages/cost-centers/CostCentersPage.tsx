import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router";
import { Money } from "../../components/Money";
import { Select } from "../../components/Select";
import { TabList, tabPanelId } from "../../components/TabList";
import { ActiveBadge, orBlank } from "../../components/ui/badges";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { DeleteDialog } from "../../components/ui/DeleteDialog";
import { PageShell } from "../../components/ui/PageShell";
import { RowActions } from "../../components/ui/RowActions";
import { SearchBox } from "../../components/ui/SearchBox";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { decimalText, toCents } from "../../lib/decimal";
import { useFilter } from "../../lib/filters";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { queryString } from "../../lib/paged";
import { forget, type CostCenter } from "../../lib/refData";
import type { Session } from "../../lib/session";
import { useListState, useWholeList } from "../../lib/useList";
import { periodLabel, periodOf, periodOptions, periodRange, serverDate, type Period } from "../accounting/accountingData";
import { PlusIcon } from "../invoices/components/icons";
import { CostCenterDialog } from "./CostCenterDialog";

const PATH = "/accounting/cost-centers/";
type View = "report" | "centers";

interface Sums {
  income: string;
  expenses: string;
  net: string;
}
interface CenterRow {
  id: string;
  code: string;
  name: string;
  level: number;
  own: Sums;
  total: Sums;
}
interface Report {
  rows: CenterRow[];
  without_center: Sums;
  total: Sums;
}

/** The centers of a company: what each of them earned and cost, and the list itself. */
export function CostCentersPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const reads = can(session.user, "accounting.reports.view");
  const views: View[] = reads ? ["report", "centers"] : ["centers"];
  const [view, setView] = useFilter<View>("view", views[0], views);
  return (
    <PageShell session={session} active="costCenters" title={t("nav.costCenters")}>
      <p className="sales-intro__sub">{t("cc.sub")}</p>
      {views.length > 1 && <div className="sales-tabs"><TabList id="centers" label={t("nav.costCenters")} tabs={views.map((id) => ({ id, label: t("cc.v." + id) }))} value={view} onChange={setView} /></div>}
      <div role="tabpanel" id={tabPanelId("centers")} aria-labelledby={"centers-tab-" + view} style={{ display: "contents" }}>
        {view === "report" ? <ReportView /> : <CentersView session={session} />}
      </div>
    </PageShell>
  );
}

/** A row of the table: a center, or what belongs to none. */
type Shown = Omit<CenterRow, "id"> & { id: string | "none" };
const textOf = (r: Shown) => r.code + " " + r.name;
const every = () => true;

function ReportView() {
  const { t, lang } = useI18n();
  const list = useListState();
  const [period, setPeriod] = useFilter<Period>("period", periodOf(serverDate()), periodOptions());
  const [sums, setSums] = useState<Sums | null>(null);
  const { start, end } = periodRange(period);
  const query = queryString({ start_date: start, end_date: end });
  const load = useCallback(async (): Promise<Shown[]> => {
    const report = await api.get<Report>("/accounting/reports/cost-centers/" + query);
    setSums(report.rows.length ? report.total : null);
    // Without centers there is nothing to compare: the empty state says how to start.
    return report.rows.length ? [...report.rows, { id: "none", code: "", name: t("cc.without"), level: 0, own: report.without_center, total: report.without_center }] : [];
  }, [query, t]);
  const data = useWholeList<Shown>(load, textOf, every, list);
  const cur = currencyLabel(t);
  const amount = (value: string) => <span className={"num" + (value.startsWith("-") ? " warn-text" : "")} dir="ltr">{value.startsWith("-") ? "-" : ""}{decimalText(toCents(value.replace("-", "")))}</span>;
  const columns = useMemo((): Column<Shown>[] => {
    const money = (key: string, header: string, of: (r: Shown) => string, extra = false): Column<Shown> => ({ key, header: `${header} (${cur})`, width: 170, end: true, extra, cell: (r) => amount(of(r)), out: (r) => Number(of(r)) });
    return [
      {
        key: "name",
        header: t("cc.one"),
        cell: (r) => (
          <span style={{ paddingInlineStart: list.query ? 0 : r.level * 24 }}>
            <Link className="row-link" to={`/accounting?report=income&center=${r.id}&period=${period}`}>{r.code && <span className="num lines__code">{r.code}</span>} <bdi>{r.name}</bdi></Link>
          </span>
        ),
        out: (r) => (r.code + " " + r.name).trim(),
      },
      money("income", t("acc.k.income"), (r) => r.total.income),
      money("expenses", t("acc.k.expenses"), (r) => r.total.expenses),
      money("net", t("cc.net"), (r) => r.total.net),
      money("own", t("cc.own"), (r) => r.own.net),
    ];
  }, [t, cur, period, list.query]);
  return (
    <>
      <p className="tab-note">{t("cc.report.note")}</p>
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t("cc.search")} />
        <Select value={period} label={t("acc.period")} ariaLabel={t("acc.period")} options={periodOptions().map((p) => ({ value: p, label: periodLabel(p, lang) }))} onChange={setPeriod} />
      </div>
      {sums && data.status === "ready" && (
        <section className="sales-kpis inv-kpis" aria-label={t("cc.total")}>
          {([["acc.k.income", sums.income], ["acc.k.expenses", sums.expenses], ["acc.k.net", sums.net]] as const).map(([key, value]) => (
            <div className="sales-kpis__item" key={key}>
              <p className="sales-kpis__label">{t(key)}</p>
              <p className="sales-kpis__value"><Money value={Number(value)} /></p>
            </div>
          ))}
        </section>
      )}
      <DataTable
        {...data}
        label={t("cc.v.report")}
        about={[periodLabel(period, lang), ...(sums ? [`${t("cc.total")}: ${t("acc.k.income")} ${decimalText(sums.income)}, ${t("acc.k.expenses")} ${decimalText(sums.expenses)}, ${t("acc.k.net")} ${decimalText(sums.net)} ${cur}`.replace(/, /g, t("ui.comma"))] : [])]}
        columns={columns}
        rowKey={(r) => r.id}
        page={list.page}
        onPage={list.setPage}
        retry={data.reload}
        filtered={list.query !== ""}
        onClear={() => list.setQuery("")}
        empty={{ title: t("cc.empty.title"), body: t("cc.empty.body") }}
      />
    </>
  );
}

interface TreeRow extends CostCenter {
  level: number;
}
/** Each center under the one it belongs to, by code. */
function tree(centers: CostCenter[]): TreeRow[] {
  const known = new Set(centers.map((c) => c.id));
  const walk = (parent: string | null, level: number): TreeRow[] => centers.filter((c) => (c.parent && known.has(c.parent) ? c.parent : null) === parent).flatMap((c) => [{ ...c, level }, ...walk(c.id, level + 1)]);
  return walk(null, 0);
}
const loadTree = async () => tree(await api.get<CostCenter[]>(PATH));
const nameOf = (c: TreeRow) => c.code + " " + c.name;

function CentersView({ session }: { session: Session }) {
  const { t } = useI18n();
  const list = useListState();
  const data = useWholeList<TreeRow>(loadTree, nameOf, every as (c: TreeRow) => boolean, list);
  const [open, setOpen] = useState<{ center: CostCenter | null } | null>(null);
  const [removing, setRemoving] = useState<CostCenter | null>(null);
  const edits = can(session.user, "accounting.cost_center.edit");
  const changed = () => {
    forget("costCenters");
    void data.reload();
  };
  const columns: Column<TreeRow>[] = [
    { key: "name", header: t("ui.name"), cell: (c) => <span style={{ paddingInlineStart: list.query ? 0 : c.level * 24 }}>{edits ? <button type="button" className="row-link" onClick={() => setOpen({ center: c })}><bdi>{c.name}</bdi></button> : <bdi>{c.name}</bdi>}</span>, out: (c) => c.name },
    { key: "code", header: t("ui.code"), width: 160, cell: (c) => <span className="num">{c.code}</span> },
    { key: "parent", header: t("cc.parent"), width: 240, cell: (c) => orBlank(c.parent_name && <bdi>{c.parent_name}</bdi>) },
    { key: "active", header: t("sales.c.status"), width: 130, cell: (c) => <ActiveBadge active={c.is_active} /> },
  ];
  const add = edits && <button type="button" className="btn btn--primary btn--new" onClick={() => setOpen({ center: null })}><PlusIcon />{t("cc.new")}</button>;
  return (
    <>
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t("cc.search")} />
        <span className="sales-filters__end">{add}</span>
      </div>
      <DataTable
        {...data}
        label={t("nav.costCenters")}
        columns={columns}
        rowKey={(c) => c.id}
        page={list.page}
        onPage={list.setPage}
        retry={data.reload}
        filtered={list.query !== ""}
        onClear={() => list.setQuery("")}
        empty={{ title: t("cc.empty.title"), body: t("cc.empty.body"), action: add }}
        actions={edits ? (c) => <RowActions name={c.name} onEdit={() => setOpen({ center: c })} onDelete={() => setRemoving(c)} /> : undefined}
      />
      {open && <CostCenterDialog center={open.center} centers={data.all} onSaved={changed} onClose={() => setOpen(null)} />}
      {removing && <DeleteDialog path={`${PATH}${removing.id}/`} name={removing.name} body={t("cc.delete.body")} onDone={changed} onClose={() => setRemoving(null)} />}
    </>
  );
}
