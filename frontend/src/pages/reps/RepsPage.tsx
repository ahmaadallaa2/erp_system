import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router";
import { useReps } from "../../components/documents/RepField";
import { Select } from "../../components/Select";
import { nextSort } from "../../components/SortHeader";
import { TabList, tabPanelId } from "../../components/TabList";
import { ActiveBadge, orBlank } from "../../components/ui/badges";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { DateRange } from "../../components/ui/DateRange";
import { DeleteDialog } from "../../components/ui/DeleteDialog";
import { PageShell } from "../../components/ui/PageShell";
import { RowActions } from "../../components/ui/RowActions";
import { SearchBox } from "../../components/ui/SearchBox";
import { can, seesWholeCompany } from "../../lib/access";
import { api } from "../../lib/api";
import { decimalText, toCents } from "../../lib/decimal";
import { useFilter, useRange, useSort } from "../../lib/filters";
import { currencyLabel, foldSearch, intText } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { PAGE_SIZE, queryString } from "../../lib/paged";
import { forget, type Rep } from "../../lib/refData";
import type { Session } from "../../lib/session";
import { useListState, usePagedList } from "../../lib/useList";
import { useRemote } from "../../lib/useRemote";
import { serverDay } from "../dashboard/viewsApi";
import { PlusIcon } from "../invoices/components/icons";
import { RepDialog } from "./RepDialog";
import { TargetDialog } from "./TargetDialog";
import { COLLECTIONS_PATH, REPS_PATH, TARGETS_PATH, firstOf, monthOf, type Collection, type Collections, type Target } from "./rep";

const TABS = { reps: "sales.rep.view", targets: "sales.target.view", collections: "sales.collection.view" } as const;
type Tab = keyof typeof TABS;

/** Sales reps: who they are, what they should sell and did, and what they collected. */
export function RepsPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const tabs = (Object.keys(TABS) as Tab[]).filter((id) => can(session.user, TABS[id]));
  const [tab, setTab] = useFilter<Tab>("tab", tabs[0], tabs);
  const View = tab === "targets" ? Targets : tab === "collections" ? CollectionsTab : Reps;
  return (
    <PageShell session={session} active="reps" title={t("nav.reps")}>
      <View key={tab} session={session} tabs={<div className="sales-tabs"><TabList id="reps" label={t("nav.reps")} tabs={tabs.map((id) => ({ id, label: t("rep.tab." + id) }))} value={tab} onChange={setTab} /></div>} panel={{ role: "tabpanel", id: tabPanelId("reps"), "aria-labelledby": "reps-tab-" + tab }} />
    </PageShell>
  );
}

interface ViewProps {
  session: Session;
  tabs: React.ReactNode;
  panel: { role: string; id: string; "aria-labelledby": string };
}

function Intro({ text, action }: { text: string; action?: React.ReactNode }) {
  return <div className="sales-intro"><p className="sales-intro__sub">{text}</p>{action}</div>;
}

function Reps({ session, tabs, panel }: ViewProps) {
  const { t } = useI18n();
  const list = useListState();
  const [active, setActive] = useFilter("active");
  const [sort, setSort] = useSort("name");
  const params = useMemo(() => ({ is_active: active || undefined, ordering: (sort.dir === "desc" ? "-" : "") + sort.key }), [active, sort]);
  const data = usePagedList<Rep>(REPS_PATH, params, list);
  const [open, setOpen] = useState<{ rep: Rep | null } | null>(null);
  const [removing, setRemoving] = useState<Rep | null>(null);
  const edits = can(session.user, "sales.rep.edit");
  const removes = can(session.user, "sales.rep.delete");
  const changed = () => {
    forget("reps");
    void data.reload();
  };
  const columns: Column<Rep>[] = [
    { key: "name", header: t("ui.name"), sort: "name", text: (r) => r.name, cell: (r) => (edits && r.can_edit ? <button type="button" className="row-link" onClick={() => setOpen({ rep: r })}>{r.name}</button> : r.name) },
    { key: "phone", header: t("ui.phone"), width: 160, cell: (r) => orBlank(r.phone && <span className="num">{r.phone}</span>) },
    { key: "branch", header: t("ui.branch"), width: 170, sort: "branch", cell: (r) => (r.branch_name ? <bdi>{r.branch_name}</bdi> : t("branch.all")) },
    { key: "user", header: t("rep.user"), width: 190, cell: (r) => orBlank(r.user_name && <bdi>{r.user_name}</bdi>) },
    { key: "customers", header: t("partners.tab.customers"), width: 110, end: true, cell: (r) => <span className="num">{intText(r.customer_count)}</span> },
    { key: "active", header: t("sales.c.status"), width: 130, cell: (r) => <ActiveBadge active={r.is_active} /> },
  ];
  const add = can(session.user, "sales.rep.create") && <button type="button" className="btn btn--primary btn--new" onClick={() => setOpen({ rep: null })}><PlusIcon />{t("rep.new")}</button>;
  return (
    <>
      <Intro text={t("rep.sub")} action={add} />
      {tabs}
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t("rep.search")} />
        <Select value={active} label={t("inv.status")} options={[{ value: "", label: t("sales.all") }, { value: "true", label: t("ui.active") }, { value: "false", label: t("ui.inactive") }]} onChange={setActive} />
      </div>
      <div {...panel}>
        <DataTable
          {...data}
          label={t("nav.reps")}
          columns={columns}
          rowKey={(r) => r.id}
          page={list.page}
          onPage={list.setPage}
          retry={data.reload}
          filtered={list.query !== "" || active !== ""}
          onClear={() => { list.setQuery(""); setActive(""); }}
          sort={sort}
          onSort={(key) => setSort((s) => nextSort(s, key, "asc"))}
          empty={{ title: t("rep.empty.title"), body: t("rep.empty.body"), action: add }}
          actions={edits || removes ? (r) => r.can_edit && <RowActions name={r.name} onEdit={edits ? () => setOpen({ rep: r }) : undefined} onDelete={removes ? () => setRemoving(r) : undefined} /> : undefined}
        />
      </div>
      {open && <RepDialog session={session} rep={open.rep} onSaved={changed} onClose={() => setOpen(null)} />}
      {removing && <DeleteDialog path={`${REPS_PATH}${removing.id}/`} name={removing.name} body={t("rep.delete.body")} onDone={changed} onClose={() => setRemoving(null)} />}
    </>
  );
}

function Targets({ session, tabs, panel }: ViewProps) {
  const { t } = useI18n();
  const list = useListState();
  const [month, setMonth] = useFilter("month", monthOf(serverDay()));
  const [of, setOf] = useFilter<"" | "rep" | "customer">("of", "", ["rep", "customer"]);
  const [sort, setSort] = useSort("month", "desc");
  const params = useMemo(() => ({ month: /^\d{4}-\d\d$/.test(month) ? firstOf(month) : undefined, of: of || undefined, ordering: (sort.dir === "desc" ? "-" : "") + sort.key }), [month, of, sort]);
  const data = usePagedList<Target>(TARGETS_PATH, params, list);
  const reps = useReps(session);
  const [open, setOpen] = useState<{ target: Target | null } | null>(null);
  const [removing, setRemoving] = useState<Target | null>(null);
  const edits = can(session.user, "sales.target.edit");
  const removes = can(session.user, "sales.target.delete");
  const cur = currencyLabel(t);
  const nameOf = (x: Target) => x.sales_rep_name ?? x.customer_name ?? "";
  const percent = (value: string | null) => orBlank(value && <span className={"num" + (Number(value) >= 100 ? " good-text" : "")}>{value}%</span>);
  const columns: Column<Target>[] = [
    { key: "name", header: t("ui.name"), text: nameOf, cell: (x) => (edits && x.can_edit ? <button type="button" className="row-link" onClick={() => setOpen({ target: x })}>{nameOf(x)}</button> : nameOf(x)) },
    { key: "of", header: t("target.of"), width: 120, cell: (x) => t(x.sales_rep ? "rep.one" : "doc.customer") },
    { key: "month", header: t("target.month"), width: 110, sort: "month", cell: (x) => <span className="num" dir="ltr">{monthOf(x.month)}</span> },
    { key: "amount", header: `${t("target.short")} (${cur})`, width: 150, end: true, sort: "amount", cell: (x) => (toCents(x.amount) ? <span className="num">{decimalText(x.amount)}</span> : orBlank("")) },
    { key: "done", header: `${t("target.done")} (${cur})`, width: 150, end: true, cell: (x) => <span className="num">{decimalText(x.achieved_amount)}</span> },
    { key: "percent", header: t("target.percent"), width: 100, end: true, cell: (x) => percent(x.amount_percent) },
    { key: "count", header: t("target.count"), width: 110, end: true, cell: (x) => (x.invoice_count ? <span className="num">{intText(x.invoice_count)}</span> : orBlank("")) },
    { key: "countDone", header: t("target.count.done"), width: 110, end: true, cell: (x) => <span className="num">{intText(x.achieved_count)}</span> },
    { key: "countPercent", header: t("target.count.percent"), width: 110, end: true, extra: true, cell: (x) => percent(x.count_percent) },
  ];
  const add = can(session.user, "sales.target.create") && <button type="button" className="btn btn--primary btn--new" onClick={() => setOpen({ target: null })}><PlusIcon />{t("target.new")}</button>;
  return (
    <>
      <Intro text={t("target.sub")} action={add} />
      {tabs}
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t("target.search")} />
        <Select value={of} label={t("target.of") + ":"} options={[{ value: "", label: t("sales.all") }, { value: "rep", label: t("rep.one") }, { value: "customer", label: t("doc.customer") }]} onChange={(x) => setOf(x as typeof of)} />
        <span className="date-range is-set"><label>{t("target.month")} <input type="month" dir="ltr" value={month} onChange={(e) => setMonth(e.target.value || "all")} /></label></span>
      </div>
      <div {...panel}>
        <DataTable
          {...data}
          label={t("rep.tab.targets")}
          columns={columns}
          rowKey={(x) => x.id}
          page={list.page}
          onPage={list.setPage}
          retry={data.reload}
          filtered={list.query !== "" || of !== "" || !["all", monthOf(serverDay())].includes(month)}
          onClear={() => { list.setQuery(""); setOf(""); setMonth("all"); }}
          sort={sort}
          onSort={(key) => setSort((s) => nextSort(s, key, "desc"))}
          empty={{ title: t("target.none.title"), body: t("target.none.body"), action: add }}
          actions={edits || removes ? (x) => x.can_edit && <RowActions name={nameOf(x)} onEdit={edits ? () => setOpen({ target: x }) : undefined} onDelete={removes ? () => setRemoving(x) : undefined} /> : undefined}
        />
      </div>
      {open && <TargetDialog session={session} target={open.target} reps={reps} start={seesWholeCompany(session) && (of === "customer" || reps.length === 0) ? "customer" : "rep"} onSaved={() => void data.reload()} onClose={() => setOpen(null)} />}
      {removing && <DeleteDialog path={`${TARGETS_PATH}${removing.id}/`} name={`${nameOf(removing)} ${monthOf(removing.month)}`} body={t("target.delete.body")} onDone={() => void data.reload()} onClose={() => setRemoving(null)} />}
    </>
  );
}

function CollectionsTab({ session, tabs, panel }: ViewProps) {
  const { t } = useI18n();
  const list = useListState();
  const [range, setRange] = useRange();
  const [sort, setSort] = useSort("net", "desc");
  const load = useCallback(() => api.get<Collections>(COLLECTIONS_PATH + queryString({ start_date: range.from, end_date: range.to, ordering: (sort.dir === "desc" ? "-" : "") + sort.key })), [range, sort]);
  const remote = useRemote<Collections | null>(load, null, true);
  const cur = currencyLabel(t);
  const q = foldSearch(list.query);
  const found = (remote.data?.rows ?? []).filter((r) => foldSearch(r.name || t("rep.none")).includes(q));
  const totals = remote.data?.totals;
  const money = (value: string) => <span className="num">{decimalText(value)}</span>;
  const columns: Column<Collection>[] = [
    { key: "name", header: t("rep.one"), sort: "name", text: (r) => r.name || t("rep.none"), cell: (r) => (r.id && can(session.user, "sales.invoice.view") ? <Link className="row-link" to={"/sales?rep=" + r.id}>{r.name}</Link> : r.name || t("rep.none")) },
    { key: "count", header: t("collect.count"), width: 130, end: true, cell: (r) => <span className="num">{intText(r.receipt_count)}</span> },
    { key: "received", header: `${t("collect.received")} (${cur})`, width: 170, end: true, sort: "received", cell: (r) => money(r.received) },
    { key: "refunded", header: `${t("collect.refunded")} (${cur})`, width: 170, end: true, cell: (r) => (toCents(r.refunded) ? money(r.refunded) : orBlank("")) },
    { key: "net", header: `${t("collect.net")} (${cur})`, width: 170, end: true, sort: "net", cell: (r) => <strong className="num">{decimalText(r.net)}</strong> },
  ];
  return (
    <>
      <Intro text={t("collect.sub")} />
      {tabs}
      {totals && (
        <dl className="facts facts--page">
          <div><dt>{t("collect.received")}</dt><dd>{money(totals.received)} {cur}</dd></div>
          <div><dt>{t("collect.refunded")}</dt><dd>{money(totals.refunded)} {cur}</dd></div>
          <div><dt>{t("collect.net")}</dt><dd>{money(totals.net)} {cur}</dd></div>
        </dl>
      )}
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t("collect.search")} />
        <DateRange value={{ from: range.from || remote.data?.start_date || "", to: range.to || remote.data?.end_date || "" }} onChange={setRange} />
      </div>
      <div {...panel}>
        <DataTable
          {...remote}
          rows={found.slice((list.page - 1) * PAGE_SIZE, list.page * PAGE_SIZE)}
          total={found.length}
          every={() => Promise.resolve(found)}
          label={t("rep.tab.collections")}
          columns={columns}
          rowKey={(r) => r.id ?? "none"}
          page={list.page}
          onPage={list.setPage}
          retry={remote.reload}
          filtered={list.query !== ""}
          onClear={() => list.setQuery("")}
          sort={sort}
          onSort={(key) => setSort((s) => nextSort(s, key, key === "name" ? "asc" : "desc"))}
          empty={{ title: t("collect.empty.title"), body: t("collect.empty.body") }}
        />
      </div>
    </>
  );
}
