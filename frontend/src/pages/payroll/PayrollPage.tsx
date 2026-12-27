import { useCallback, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { Count } from "../../components/Count";
import { usePlaces } from "../../components/documents/usePlaces";
import { nextSort, type SortState } from "../../components/SortHeader";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { SelectField, useForm } from "../../components/ui/form";
import { PageShell } from "../../components/ui/PageShell";
import { RecordDialog } from "../../components/ui/RecordDialog";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import "../../components/ui/stage.css";
import { compactValue } from "../../components/charts/format";
import { can, seesWholeCompany } from "../../lib/access";
import { api } from "../../lib/api";
import { decimalText, toCents } from "../../lib/decimal";
import { currencyLabel, moneyText } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { useListState, usePagedList } from "../../lib/useList";
import { useRemote } from "../../lib/useRemote";
import { serverDay } from "../dashboard/viewsApi";
import { PayBadge } from "./PayBadge";
import { ADVANCES, at, EMPLOYEES, monthChoices, monthText, PAYROLL, type Run, type RunRow, type Summary } from "./payroll";
import "./payroll.css";

const STAGES = ["draft", "submitted", "approved", "paid"];

/** The salaries of this month: where each branch stands, what waits, and the payrolls of the months before. */
export function PayrollPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const { status, data, forbidden, reload } = useRemote<Summary | null>(useCallback(() => api.get<Summary>(at(PAYROLL) + "summary/"), []), null, true);
  return (
    <PageShell session={session} active="payroll" title={t("nav.payroll")}>
      {status === "error" ? <ErrorState forbidden={forbidden} retry={reload} /> : data ? <Month session={session} data={data} /> : <LoadingCard />}
    </PageShell>
  );
}

function Month({ session, data }: { session: Session; data: Summary }) {
  const { t, lang } = useI18n();
  const cur = currencyLabel(t);
  const writes = can(session.user, "payroll.run.create");
  const [start, setStart] = useState<{ branch?: string } | null>(null);
  const { waiting: w } = data;
  const todo = ([["runs_to_approve", w.runs_to_approve, PAYROLL], ["advances_to_approve", w.advances_to_approve, ADVANCES + "?status=requested"], ["runs_to_pay", w.runs_to_pay, PAYROLL], ["advances_to_pay", w.advances_to_pay, ADVANCES + "?status=approved"]] as const).filter(([, n]) => n);

  if (!data.employees && !data.branches.length)
    return (
      <section className="first-steps">
        <h2>{t("payroll.start.title")}</h2>
        <p>{t("payroll.start.body")}</p>
        <ol>{["employees", "advances", "month", "pay"].map((step) => <li key={step}>{t("payroll.start." + step)}</li>)}</ol>
        {can(session.user, "payroll.employee.create") && <Link className="btn btn--primary" to={EMPLOYEES}>{t("emp.new")}</Link>}
      </section>
    );

  return (
    <>
      <section className="ink-card" aria-label={t("payroll.of", { month: monthText(data.month, lang) })}>
        <div className="ink-card__head">
          <div>
            <p className="ink-card__label">{t("payroll.of", { month: monthText(data.month, lang) })}</p>
            <p className="ink-card__value"><Count value={Number(data.salaries)} text={moneyText} /> <span className="cur">{cur}</span></p>
            <p className="ink-card__note">{t("payroll.people", { n: data.employees })}{toCents(data.advances.left) > 0n && <>{t("ui.comma")}{t("payroll.advances")} <b className="num">{decimalText(data.advances.left)}</b> {cur}</>}</p>
          </div>
          <div className="ink-card__tools">
            {writes && <button type="button" className="btn btn--gold" onClick={() => setStart({})}>{t("run.new")}</button>}
            <Link className="btn btn--on-ink" to={ADVANCES}>{t("nav.advances")}</Link>
          </div>
        </div>
        <div className="pay-body">
          <ul className="pay-branches">
            {data.branches.map((b) => {
              const at = b.run ? STAGES.indexOf(b.run.status) : -1;
              return (
                <li key={b.branch}>
                  <div className="pay-branches__who"><bdi>{b.name}</bdi><span>{t("payroll.people", { n: b.employees })}{t("ui.comma")}<span className="num">{decimalText(b.run?.net ?? b.salaries)}</span> {cur}</span></div>
                  <ol className="pay-track" aria-hidden="true">{STAGES.map((s, i) => <li key={s} className={i <= at ? "is-done" : undefined} />)}</ol>
                  <span className="pay-branches__state">{t(b.run ? "run.s." + b.run.status : "payroll.notStarted")}</span>
                  {b.run ? <Link to={`${PAYROLL}/${b.run.id}`} aria-label={`${t("fu.view")} ${b.name}`}>{t("fu.view")}</Link> : writes ? <button type="button" onClick={() => setStart({ branch: b.branch })} aria-label={`${t("payroll.begin")} ${b.name}`}>{t("payroll.begin")}</button> : <span />}
                </li>
              );
            })}
          </ul>
          <MonthBars months={data.months} />
        </div>
        {todo.length > 0 && <p className="ink-card__waiting">{t("payroll.waiting")}{todo.map(([key, n, to]) => <Link key={key} to={to}>{t("payroll.w." + key, { n: n! })}</Link>)}</p>}
      </section>
      {data.without_salary > 0 && <p className="note">{t("payroll.noSalary", { n: data.without_salary })} <Link className="ref-link" to={EMPLOYEES}>{t("nav.employees")}</Link></p>}
      <Runs session={session} />
      {start && <StartDialog session={session} branch={start.branch} onClose={() => setStart(null)} />}
    </>
  );
}

/** What the salaries cost in each of the last 12 months. */
function MonthBars({ months }: { months: Summary["months"] }) {
  const { t, lang } = useI18n();
  const rtl = lang === "ar";
  const top = Math.max(...months.map((m) => Number(m.cost)), 1);
  const any = months.some((m) => Number(m.cost) > 0);
  return (
    <figure className="pay-bars">
      <figcaption>{t("payroll.year")}</figcaption>
      {any ? (
        <ol>
          {months.map((m) => (
            <li key={m.month}>
              <span className="pay-bars__plot">
                <span className="pay-bars__value num">{Number(m.cost) > 0 && compactValue(Number(m.cost), top, t, rtl)}</span>
                <span className="pay-bars__bar" style={{ blockSize: `${(Number(m.cost) / top) * 100}%` }} aria-hidden="true" />
              </span>
              <span className="pay-bars__name">{monthText(m.month, lang, true)}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p>{t("payroll.year.none")}</p>
      )}
    </figure>
  );
}

function Runs({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  const list = useListState();
  const [sort, setSort] = useState<SortState<string>>({ key: "month", dir: "desc" });
  const data = usePagedList<RunRow>(at(PAYROLL), useMemo(() => ({ ordering: (sort.dir === "desc" ? "-" : "") + sort.key }), [sort]), list);
  const cur = currencyLabel(t);
  const columns: Column<RunRow>[] = [
    { key: "month", header: t("run.month"), sort: "month", cell: (r) => <Link className="row-link" to={`${PAYROLL}/${r.id}`}>{monthText(r.month, lang)}</Link> },
    ...(seesWholeCompany(session) ? [{ key: "branch", header: t("ui.branch"), sort: "branch", text: (r: RunRow) => r.branch_name, cell: (r: RunRow) => <bdi>{r.branch_name}</bdi> }] : []),
    { key: "no", header: t("own.no"), width: 140, sort: "number", cell: (r) => <span className="num">{r.number}</span> },
    { key: "people", header: t("nav.employees"), width: 120, end: true, sort: "employees", cell: (r) => <span className="num">{r.employees}</span> },
    { key: "cost", header: `${t("run.cost")} (${cur})`, width: 170, end: true, sort: "cost", cell: (r) => <span className="num">{decimalText(r.cost)}</span> },
    { key: "net", header: `${t("run.net")} (${cur})`, width: 170, end: true, sort: "net", cell: (r) => <b className="num">{decimalText(r.net)}</b> },
    { key: "status", header: t("sales.c.status"), width: 200, cell: (r) => <PayBadge kind="run" status={r.status} /> },
  ];
  return (
    <div className="panel panel--list">
      <h2 className="panel__title">{t("payroll.all")}</h2>
      <DataTable
        {...data}
        label={t("payroll.all")}
        columns={columns}
        rowKey={(r) => r.id}
        page={list.page}
        onPage={list.setPage}
        retry={data.reload}
        filtered={false}
        onClear={() => {}}
        empty={{ title: t("run.empty"), body: t("run.empty.body") }}
        sort={sort}
        onSort={(key) => { setSort((s) => nextSort(s, key, key === "branch" ? "asc" : "desc")); list.setPage(1); }}
      />
    </div>
  );
}

function StartDialog({ session, branch, onClose }: { session: Session; branch?: string; onClose: () => void }) {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const places = usePlaces(session, false);
  const form = useForm({ branch: branch ?? "", month: serverDay().slice(0, 8) + "01" }, (v) => (v.branch || places.defaultBranch ? {} : { branch: t("srv.branchRequired") }) as Record<string, string>);
  const { values: v, set, errors: e } = form;
  const chosen = v.branch || places.defaultBranch;
  return (
    <RecordDialog
      title={t("run.new")}
      form={form}
      size="sm"
      saveLabel={t("run.make")}
      onSave={async (values) => {
        const run = await api.post<Run>(at(PAYROLL), { month: values.month, branch: chosen });
        navigate(`${PAYROLL}/${run.id}`);
      }}
      onClose={onClose}
    >
      <SelectField wide label={t("run.month")} required value={v.month} error={e.month} options={monthChoices(serverDay(), 13, lang)} onChange={(month) => set({ month })} />
      {(places.branches.length > 1 || !chosen) && <SelectField wide label={t("ui.branch")} required value={chosen} error={e.branch} placeholder={chosen ? undefined : t("ui.choose")} options={places.branches.map((b) => ({ value: b.id, label: b.name }))} onChange={(value) => set({ branch: value })} />}
      <p className="fld__hint fld--wide">{t("run.new.hint")}</p>
    </RecordDialog>
  );
}
