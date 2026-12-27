import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { usePlaces } from "../../components/documents/usePlaces";
import { Select } from "../../components/Select";
import { nextSort, type SortState } from "../../components/SortHeader";
import { orBlank } from "../../components/ui/badges";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { PageShell } from "../../components/ui/PageShell";
import { SearchBox } from "../../components/ui/SearchBox";
import { can, seesWholeCompany } from "../../lib/access";
import { decimalText, toCents } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { useListState, usePagedList } from "../../lib/useList";
import { PlusIcon } from "../invoices/components/icons";
import { isoDateText } from "../invoices/lib/data";
import { EmployeeDialog } from "./EmployeeDialog";
import { at, EMPLOYEES, type Employee } from "./payroll";

/** Who works in the company, what each one earns now, and what is left of their advances. */
export function EmployeesPage({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const places = usePlaces(session, false);
  const whole = seesWholeCompany(session) && places.branches.length > 1;
  const [state, setState] = useState("working");
  const [branch, setBranch] = useState("");
  const [adding, setAdding] = useState(false);
  const list = useListState();
  const [sort, setSort] = useState<SortState<string>>({ key: "name", dir: "asc" });
  const params = useMemo(() => ({ state: state || undefined, branch: branch || undefined, ordering: (sort.dir === "desc" ? "-" : "") + sort.key }), [state, branch, sort]);
  const data = usePagedList<Employee>(at(EMPLOYEES), params, list);
  const cur = currencyLabel(t);
  const pick = (set: (value: string) => void) => (value: string) => {
    set(value);
    list.setPage(1);
  };

  const columns: Column<Employee>[] = [
    { key: "name", header: t("ui.name"), sort: "name", text: (e) => e.name, cell: (e) => <Link className="row-link" to={`${EMPLOYEES}/${e.id}`}><bdi>{e.name}</bdi></Link> },
    { key: "no", header: t("emp.no"), width: 130, sort: "number", cell: (e) => <span className="num">{e.number}</span> },
    { key: "job", header: t("emp.job"), width: 200, sort: "job_title", text: (e) => e.job_title, cell: (e) => orBlank(e.job_title) },
    ...(whole ? [{ key: "branch", header: t("ui.branch"), width: 190, sort: "branch", text: (e: Employee) => e.branch_name, cell: (e: Employee) => <bdi>{e.branch_name}</bdi> }] : []),
    state === "left"
      ? { key: "left", header: t("emp.left"), width: 150, cell: (e) => (e.left_on ? isoDateText(e.left_on, lang) : orBlank("")) }
      : { key: "hired", header: t("emp.hired"), width: 150, sort: "hired_on", cell: (e) => isoDateText(e.hired_on, lang) },
    { key: "salary", header: `${t("sal.monthly")} (${cur})`, width: 170, end: true, sort: "monthly_salary", cell: (e) => (e.monthly_salary ? <span className="num">{decimalText(e.monthly_salary)}</span> : <span className="warn-text">{t("sal.none")}</span>) },
    { key: "owes", header: `${t("emp.owes")} (${cur})`, width: 170, end: true, sort: "owes", cell: (e) => (toCents(e.owes) ? <span className="num">{decimalText(e.owes)}</span> : orBlank("")) },
  ];
  const add = can(session.user, "payroll.employee.create") && <button type="button" className="btn btn--primary btn--new" onClick={() => setAdding(true)}><PlusIcon />{t("emp.new")}</button>;

  return (
    <PageShell session={session} active="employees" title={t("nav.employees")}>
      <div className="sales-intro">
        <p className="sales-intro__sub">{t("emp.sub")}</p>
        {add}
      </div>
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t("emp.search")} />
        <Select value={state} label={t("inv.status")} options={[{ value: "working", label: t("emp.working") }, { value: "left", label: t("emp.gone") }, { value: "", label: t("sales.all") }]} onChange={pick(setState)} />
        {whole && <Select value={branch} label={t("ui.branch") + ":"} options={[{ value: "", label: t("sales.all") }, ...places.branches.map((b) => ({ value: b.id, label: b.name }))]} onChange={pick(setBranch)} />}
      </div>
      <DataTable
        {...data}
        label={t("nav.employees")}
        columns={columns}
        rowKey={(e) => e.id}
        page={list.page}
        onPage={list.setPage}
        retry={data.reload}
        filtered={list.query !== "" || state !== "working" || branch !== ""}
        onClear={() => { list.setQuery(""); setBranch(""); pick(setState)("working"); }}
        empty={{ title: t("emp.empty"), body: t("emp.empty.body"), action: add }}
        sort={sort}
        onSort={(key) => { setSort((s) => nextSort(s, key, key === "monthly_salary" || key === "owes" ? "desc" : "asc")); list.setPage(1); }}
      />
      {adding && <EmployeeDialog session={session} employee={null} onDone={(saved) => navigate(`${EMPLOYEES}/${saved.id}`)} onClose={() => setAdding(false)} />}
    </PageShell>
  );
}
