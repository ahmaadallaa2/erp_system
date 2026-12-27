import { useMemo } from "react";
import { Link, useSearchParams } from "react-router";
import { StatusBadge } from "../../components/documents/status";
import { NoAccessPage } from "../../components/NoAccessPage";
import { Select } from "../../components/Select";
import { nextSort } from "../../components/SortHeader";
import { draftBulk } from "../../components/ui/bulk";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { PageShell } from "../../components/ui/PageShell";
import { SearchBox } from "../../components/ui/SearchBox";
import { can } from "../../lib/access";
import { decimalText } from "../../lib/decimal";
import { useFilter, useSort } from "../../lib/filters";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { useListState, usePagedList } from "../../lib/useList";
import { isoDateText } from "../invoices/lib/data";
import { SIDE } from "../invoices/lib/invoice";
import type { InvoiceKind } from "../invoices/lib/kind";
import { RETURNS_PATH, type ReturnRow } from "./return";

export function ReturnsPage({ session }: { session: Session }) {
  const [url] = useSearchParams();
  const kind: InvoiceKind = url.get("kind") === "purchases" ? "purchases" : "sales";
  if (!can(session.user, `${kind}.return.view`)) return <NoAccessPage session={session} active="returns" />;
  return <ReturnList key={kind} session={session} kind={kind} />;
}

function ReturnList({ session, kind }: { session: Session; kind: InvoiceKind }) {
  const { t, lang } = useI18n();
  const list = useListState();
  const [status, setStatus] = useFilter("status");
  const [sort, setSort] = useSort("date", "desc");
  const params = useMemo(() => ({ kind, status: status || undefined, ordering: (sort.dir === "desc" ? "-" : "") + sort.key }), [kind, status, sort]);
  const data = usePagedList<ReturnRow>(RETURNS_PATH, params, list);
  const columns: Column<ReturnRow>[] = [
    { key: "no", header: t("ret.no"), width: 140, sort: "number", cell: (r) => <Link className="row-link" to={"/returns/" + r.id}><span className="num">{r.number}</span></Link> },
    { key: "date", header: t("sales.c.date"), width: 150, sort: "date", cell: (r) => isoDateText(r.date, lang) },
    { key: "partner", header: t("doc." + SIDE[kind].side), text: (r) => r.partner_name, cell: (r) => r.partner_name },
    { key: "invoice", header: t("ret.invoice"), width: 150, cell: (r) => <Link className="ref-link" to={`${SIDE[kind].nav}/${r.invoice}`}><span className="num">{r.invoice_number}</span></Link> },
    { key: "branch", header: t("ui.branch"), width: 150, cell: (r) => <bdi>{r.branch_name}</bdi> },
    { key: "total", header: `${t("sales.c.total")} (${currencyLabel(t)})`, width: 160, end: true, sort: "total", cell: (r) => <span className="num">{decimalText(r.total_amount)}</span> },
    { key: "status", header: t("sales.c.status"), width: 130, cell: (r) => <StatusBadge voucher status={r.status} /> },
  ];
  return (
    <PageShell session={session} active="returns" title={t("nav.returns." + kind)}>
      <p className="sales-intro__sub">{t("ret.sub")}</p>
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t("ret.search")} />
        <Select value={status} label={t("inv.status")} options={[{ value: "", label: t("sales.all") }, { value: "draft", label: t("sales.tab.draft") }, { value: "posted", label: t("status.v.posted") }]} onChange={(x) => { setStatus(x); }} />
      </div>
      <DataTable
        {...data}
        label={t("nav.returns." + kind)}
        columns={columns}
        rowKey={(r) => r.id}
        page={list.page}
        onPage={list.setPage}
        retry={data.reload}
        filtered={list.query !== "" || status !== ""}
        onClear={() => { list.setQuery(""); setStatus(""); }}
        bulk={draftBulk<ReturnRow>(t, RETURNS_PATH, { post: can(session.user, `${kind}.return.post`), remove: can(session.user, `${kind}.return.create`) }, { can: (r) => r.status === "draft", name: (r) => r.number, amount: (r) => r.total_amount, order: (r) => r.date + r.number })}
        empty={{ title: t("ret.empty.title"), body: t("ret.empty.body") }}
        sort={sort}
        onSort={(key) => { setSort((s) => nextSort(s, key, "desc")); }}
      />
    </PageShell>
  );
}
