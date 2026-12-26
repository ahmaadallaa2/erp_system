import { useCallback, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { StatusBadge } from "../../components/documents/status";
import { Select } from "../../components/Select";
import { orBlank } from "../../components/ui/badges";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { DateRange, NO_RANGE } from "../../components/ui/DateRange";
import { PageShell } from "../../components/ui/PageShell";
import { SearchBox } from "../../components/ui/SearchBox";
import { can } from "../../lib/access";
import { decimalText } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { refList, type Branch } from "../../lib/refData";
import { documentListHref } from "../../lib/routes";
import type { Session } from "../../lib/session";
import { useListState, usePagedList } from "../../lib/useList";
import { useRemote } from "../../lib/useRemote";
import { PlusIcon } from "../invoices/components/icons";
import { isoDateText } from "../invoices/lib/data";
import { JOURNAL_TYPES, type EntryRow } from "./entry";

const STATUSES = ["draft", "posted", "cancelled"] as const;

/** Journal entries, newest first. Posting a document creates one; an accountant can write one by hand too. */
export function JournalPage({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  const [url] = useSearchParams();
  const list = useListState(url.get("q") ?? "");
  const [type, setType] = useState("");
  const [status, setStatus] = useState("");
  const [branch, setBranch] = useState("");
  const [range, setRange] = useState(NO_RANGE);
  const params = useMemo(
    () => ({ journal_type: type || undefined, status: status || undefined, branch: branch || undefined, date_from: range.from || undefined, date_to: range.to || undefined }),
    [type, status, branch, range]
  );
  const data = usePagedList<EntryRow>("/accounting/journal-entries/", params, list);
  const { data: branches } = useRemote<Branch[]>(useCallback(() => refList("branches"), []), []);
  const branchName = useMemo(() => new Map(branches.map((b) => [b.id, b.name])), [branches]);
  const pick = (set: (value: string) => void) => (value: string) => {
    set(value);
    list.setPage(1);
  };
  const all = { value: "", label: t("sales.all") };

  const columns: Column<EntryRow>[] = [
    { key: "no", header: t("acc.c.entry"), width: 140, cell: (e) => <Link className="row-link" to={"/journal/" + e.id}><span className="num">{e.entry_number}</span></Link> },
    { key: "date", header: t("acc.c.date"), width: 150, cell: (e) => isoDateText(e.date, lang) },
    { key: "journal", header: t("je.journal"), cell: (e) => t("je.type." + e.journal.type) },
    {
      key: "ref",
      header: t("acc.c.ref"),
      width: 180,
      cell: (e) => {
        const href = documentListHref(e.reference);
        return href ? <Link className="ref-link" to={href}><span className="num">{e.reference}</span></Link> : orBlank(e.reference && <bdi>{e.reference}</bdi>);
      },
    },
    // An entry without a branch is about the whole company (its capital, for example).
    { key: "branch", header: t("ui.branch"), width: 160, cell: (e) => (e.branch ? <bdi>{branchName.get(e.branch) ?? ""}</bdi> : t("je.company")) },
    { key: "amount", header: `${t("je.amount")} (${currencyLabel(t)})`, width: 170, end: true, cell: (e) => <span className="num">{decimalText(e.total_debit)}</span> },
    { key: "status", header: t("sales.c.status"), width: 130, cell: (e) => <StatusBadge voucher status={e.status} /> },
  ];

  return (
    <PageShell session={session} active="journal" title={t("nav.journal")}>
      <div className="sales-intro">
        <p className="sales-intro__sub">{t("je.sub")}</p>
        {can(session.user, "accounting.journal_entry.create") && <Link className="btn btn--primary btn--new" to="/journal/new"><PlusIcon />{t("je.new")}</Link>}
      </div>
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t("je.search")} />
        <Select value={type} label={t("je.journal") + ":"} options={[all, ...JOURNAL_TYPES.map((x) => ({ value: x, label: t("je.type." + x) }))]} onChange={pick(setType)} />
        <Select value={status} label={t("inv.status")} options={[all, ...STATUSES.map((x) => ({ value: x, label: t(x === "draft" ? "sales.tab.draft" : "status.v." + x) }))]} onChange={pick(setStatus)} />
        {branches.length > 1 && <Select value={branch} label={t("ui.branch") + ":"} options={[all, ...branches.map((b) => ({ value: b.id, label: b.name }))]} onChange={pick(setBranch)} />}
        <DateRange value={range} onChange={(r) => { setRange(r); list.setPage(1); }} />
      </div>
      <DataTable
        {...data}
        label={t("nav.journal")}
        columns={columns}
        rowKey={(e) => e.id}
        page={list.page}
        onPage={list.setPage}
        retry={data.reload}
        filtered={list.query !== "" || type !== "" || status !== "" || branch !== "" || range.from !== "" || range.to !== ""}
        onClear={() => { list.setQuery(""); setType(""); setStatus(""); setBranch(""); setRange(NO_RANGE); }}
        empty={{ title: t("je.empty.title"), body: t("je.empty.body") }}
      />
    </PageShell>
  );
}
