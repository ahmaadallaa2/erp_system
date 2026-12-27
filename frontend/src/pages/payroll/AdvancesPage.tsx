import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Select } from "../../components/Select";
import { nextSort, type SortState } from "../../components/SortHeader";
import { orBlank } from "../../components/ui/badges";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { PageShell } from "../../components/ui/PageShell";
import { SearchBox } from "../../components/ui/SearchBox";
import { can } from "../../lib/access";
import { decimalText, toCents } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { useListState, usePagedList } from "../../lib/useList";
import { PlusIcon } from "../invoices/components/icons";
import { isoDateText } from "../invoices/lib/data";
import { AdvanceDialog } from "./AdvanceDialog";
import { Progress } from "./EmployeePage";
import { PayBadge } from "./PayBadge";
import { ADVANCES, at, type Advance } from "./payroll";
import "./payroll.css";

const STATES = ["requested", "approved", "open", "rejected", "cancelled"];

/** Money that employees borrowed: who asked, what was approved, and what is left. */
export function AdvancesPage({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const [url, setUrl] = useSearchParams();
  const status = url.get("status") ?? "";
  const [asking, setAsking] = useState(url.has("new"));
  const list = useListState();
  const [sort, setSort] = useState<SortState<string>>({ key: "date", dir: "desc" });
  const params = useMemo(
    () => ({ status: status === "open" ? undefined : status || undefined, open: status === "open" ? "true" : undefined, ordering: (sort.dir === "desc" ? "-" : "") + sort.key }),
    [status, sort]
  );
  const data = usePagedList<Advance>(at(ADVANCES), params, list);
  const cur = currencyLabel(t);
  const pick = (value: string) => {
    setUrl(value ? { status: value } : {}, { replace: true });
    list.setPage(1);
  };

  const columns: Column<Advance>[] = [
    { key: "no", header: t("own.no"), width: 130, sort: "number", cell: (a) => <Link className="row-link" to={`${ADVANCES}/${a.id}`}><span className="num">{a.number}</span></Link> },
    { key: "employee", header: t("adv.employee"), sort: "employee", text: (a) => a.employee_name, cell: (a) => <bdi>{a.employee_name}</bdi> },
    { key: "date", header: t("adv.date"), width: 150, sort: "date", cell: (a) => isoDateText(a.date, lang) },
    { key: "amount", header: `${t("pay.amount")} (${cur})`, width: 240, sort: "amount", out: (a) => Number(a.amount), cell: (a) => <Progress advance={a} /> },
    { key: "instalment", header: `${t("adv.instalment")} (${cur})`, width: 150, end: true, sort: "instalment", cell: (a) => <span className="num">{decimalText(a.instalment)}</span> },
    { key: "balance", header: `${t("adv.left")} (${cur})`, width: 150, end: true, sort: "balance", cell: (a) => (a.status === "paid" && toCents(a.balance) ? <span className="num">{decimalText(a.balance)}</span> : orBlank("")) },
    { key: "status", header: t("sales.c.status"), width: 190, cell: (a) => <PayBadge kind="adv" status={a.status} settled={a.status === "paid" && toCents(a.balance) === 0n} /> },
  ];
  const add = can(session.user, "payroll.advance.create") && <button type="button" className="btn btn--primary btn--new" onClick={() => setAsking(true)}><PlusIcon />{t("adv.new")}</button>;

  return (
    <PageShell session={session} active="advances" title={t("nav.advances")}>
      <div className="sales-intro">
        <p className="sales-intro__sub">{t("adv.sub")}</p>
        {add}
      </div>
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t("adv.search")} />
        <Select value={status} label={t("inv.status")} options={[{ value: "", label: t("sales.all") }, ...STATES.map((s) => ({ value: s, label: t("adv.s." + s) }))]} onChange={pick} />
      </div>
      <DataTable
        {...data}
        label={t("nav.advances")}
        columns={columns}
        rowKey={(a) => a.id}
        page={list.page}
        onPage={list.setPage}
        retry={data.reload}
        filtered={list.query !== "" || status !== ""}
        onClear={() => { list.setQuery(""); pick(""); }}
        empty={{ title: t("adv.empty"), body: t("adv.empty.body"), action: add }}
        sort={sort}
        onSort={(key) => { setSort((s) => nextSort(s, key, key === "employee" ? "asc" : "desc")); list.setPage(1); }}
      />
      {asking && <AdvanceDialog onDone={(a) => navigate(`${ADVANCES}/${a.id}`)} onClose={() => setAsking(false)} />}
    </PageShell>
  );
}
