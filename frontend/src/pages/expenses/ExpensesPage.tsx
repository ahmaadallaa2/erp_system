import { useCallback, useMemo } from "react";
import { Link } from "react-router";
import { StatusBadge } from "../../components/documents/status";
import { Select } from "../../components/Select";
import { nextSort } from "../../components/SortHeader";
import { orBlank } from "../../components/ui/badges";
import { draftBulk } from "../../components/ui/bulk";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { DateRange, NO_RANGE } from "../../components/ui/DateRange";
import { PageShell } from "../../components/ui/PageShell";
import { SearchBox } from "../../components/ui/SearchBox";
import { can } from "../../lib/access";
import { decimalText } from "../../lib/decimal";
import { useFilter, useRange, useSort } from "../../lib/filters";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { refList, type Account } from "../../lib/refData";
import type { Session } from "../../lib/session";
import { useListState, usePagedList } from "../../lib/useList";
import { useRemote } from "../../lib/useRemote";
import { PlusIcon } from "../invoices/components/icons";
import { isoDateText } from "../invoices/lib/data";
import { EXPENSES, EXPENSES_PATH, type Expense } from "./expense";

const STATUSES = ["draft", "posted", "cancelled"] as const;

/** What the company spends on rent, salaries and the like. */
export function ExpensesPage({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  const list = useListState();
  const [status, setStatus] = useFilter("status");
  const [account, setAccount] = useFilter("account");
  const [range, setRange] = useRange();
  const [sort, setSort] = useSort("date", "desc");
  const params = useMemo(
    () => ({ status: status || undefined, account: account || undefined, date_from: range.from || undefined, date_to: range.to || undefined, ordering: (sort.dir === "desc" ? "-" : "") + sort.key }),
    [status, account, range, sort]
  );
  const data = usePagedList<Expense>(EXPENSES_PATH, params, list);
  const { data: accounts } = useRemote<Account[]>(useCallback(() => (can(session.user, "accounting.account.view") ? refList("accounts") : Promise.resolve([])), [session]), []);
  const kinds = accounts.filter((a) => a.account_type === "expense");
  const cur = currencyLabel(t);
  const all = { value: "", label: t("sales.all") };

  const columns: Column<Expense>[] = [
    { key: "no", header: t("exp.no"), width: 140, sort: "number", cell: (e) => <Link className="row-link" to={`${EXPENSES}/${e.id}`}><span className="num">{e.number}</span></Link> },
    { key: "date", header: t("sales.c.date"), width: 150, sort: "date", cell: (e) => isoDateText(e.date, lang) },
    { key: "account", header: t("exp.account"), sort: "account", text: (e) => e.account_name, cell: (e) => e.account_name },
    { key: "payee", header: t("exp.payee"), text: (e) => e.payee, cell: (e) => orBlank(e.payee) },
    { key: "branch", header: t("ui.branch"), width: 150, cell: (e) => <bdi>{e.branch_name}</bdi> },
    { key: "from", header: t("exp.from"), extra: true, cell: (e) => e.paid_from_name },
    { key: "reference", header: t("pay.reference"), extra: true, cell: (e) => e.reference },
    { key: "notes", header: t("ui.notes"), extra: true, cell: (e) => e.notes },
    { key: "amount", header: `${t("pay.amount")} (${cur})`, width: 160, end: true, sort: "amount", cell: (e) => <span className="num">{decimalText(e.amount)}</span> },
    { key: "status", header: t("sales.c.status"), width: 130, cell: (e) => <StatusBadge voucher status={e.status} /> },
  ];
  const add = can(session.user, "accounting.expense.create") && <Link className="btn btn--primary btn--new" to={EXPENSES + "/new"}><PlusIcon />{t("exp.new")}</Link>;

  return (
    <PageShell session={session} active="expenses" title={t("nav.expenses")}>
      <div className="sales-intro">
        <p className="sales-intro__sub">{t("exp.sub")}</p>
        {add}
      </div>
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t("exp.search")} />
        <Select value={status} label={t("inv.status")} options={[all, ...STATUSES.map((x) => ({ value: x, label: t(x === "draft" ? "sales.tab.draft" : "status.v." + x) }))]} onChange={setStatus} />
        {kinds.length > 1 && <Select value={account} label={t("exp.account") + ":"} options={[all, ...kinds.map((a) => ({ value: a.id, label: a.name }))]} onChange={setAccount} />}
        <DateRange value={range} onChange={(r) => { setRange(r); }} />
      </div>
      <DataTable
        {...data}
        label={t("nav.expenses")}
        columns={columns}
        rowKey={(e) => e.id}
        page={list.page}
        onPage={list.setPage}
        retry={data.reload}
        filtered={list.query !== "" || status !== "" || account !== "" || range.from !== "" || range.to !== ""}
        onClear={() => { list.setQuery(""); setStatus(""); setAccount(""); setRange(NO_RANGE); }}
        bulk={draftBulk<Expense>(t, EXPENSES_PATH, { post: can(session.user, "accounting.expense.post"), remove: can(session.user, "accounting.expense.delete") }, { can: (e) => e.status === "draft", name: (e) => e.number, amount: (e) => e.amount, order: (e) => e.date + e.number })}
        empty={{ title: t("exp.empty.title"), body: t("exp.empty.body"), action: add }}
        sort={sort}
        onSort={(key) => { setSort((s) => nextSort(s, key, key === "date" || key === "amount" ? "desc" : "asc")); }}
      />
    </PageShell>
  );
}
