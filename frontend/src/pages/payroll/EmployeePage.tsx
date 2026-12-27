import { useCallback, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { orBlank } from "../../components/ui/badges";
import { DeleteDialog } from "../../components/ui/DeleteDialog";
import { PageShell } from "../../components/ui/PageShell";
import { RowActions } from "../../components/ui/RowActions";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import "../../components/ui/stage.css";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { decimalText, toCents } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import type { ApiPage } from "../../lib/paged";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { serverDay } from "../dashboard/viewsApi";
import { isoDateText } from "../invoices/lib/data";
import { AdvanceDialog } from "./AdvanceDialog";
import { EmployeeDialog, SalaryDialog } from "./EmployeeDialog";
import { PayBadge } from "./PayBadge";
import { PayslipSheets } from "./PayslipSheets";
import { ADVANCES, at, EMPLOYEES, monthFrom, monthText, PARTS, PAYROLL, type Advance, type Employee, type Payslip, type Salary } from "./payroll";
import "./payroll.css";
import { DocumentFoot } from "../../components/documents/DocumentFoot";

interface Data {
  employee: Employee;
  salaries: Salary[];
  payslips: Payslip[];
  advances: Advance[];
}

/** One employee: the salary and its history, the advances, and every payslip. */
export function EmployeePage({ session }: { session: Session }) {
  const { t } = useI18n();
  const { id = "" } = useParams();
  const { status, data, forbidden, missing, reload } = useRemote<Data | null>(
    useCallback(async () => {
      const path = at(EMPLOYEES, id);
      const [employee, salaries, payslips, advances] = await Promise.all([
        api.get<Employee>(path),
        api.get<Salary[]>(path + "salaries/"),
        api.get<Payslip[]>(path + "payslips/"),
        api.get<ApiPage<Advance>>(`${at(ADVANCES)}?employee=${id}`),
      ]);
      return { employee, salaries, payslips, advances: advances.results };
    }, [id]),
    null,
    true
  );
  return (
    <PageShell session={session} active="employees" title={data?.employee.name ?? t("nav.employees")} back={{ to: EMPLOYEES, label: t("nav.employees") }}>
      {status === "error" ? <ErrorState forbidden={forbidden} missing={missing} retry={reload} /> : data ? <Record session={session} {...data} reload={reload} /> : <LoadingCard />}
    </PageShell>
  );
}

type Open = "edit" | "delete" | "salary" | "advance" | { drop: Salary } | { print: Payslip } | null;

function Record({ session, employee, salaries, payslips, advances, reload }: Data & { session: Session; reload: () => Promise<void> }) {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const [open, setOpen] = useState<Open>(null);
  const close = useCallback(() => setOpen(null), []);
  const edits = can(session.user, "payroll.employee.edit");
  const cur = currencyLabel(t);
  const money = (value: string) => <><span className="num">{decimalText(value)}</span> {cur}</>;
  const now = salaries.find((s) => s.effective_from <= monthFrom(serverDay(), 0));
  const first = payslips.length ? monthFrom(payslips[0].month, 1) : employee.hired_on.slice(0, 8) + "01";
  const which = open && typeof open === "object" ? open : null;
  return (
    <>
      <div className="doc-head">
        <div className="doc-head__badges">
          <span className="num">{employee.number}</span>
          {employee.job_title && <bdi>{employee.job_title}</bdi>}
          {employee.left_on && <span className="status status--draft">{t("emp.goneOn", { date: isoDateText(employee.left_on, lang) })}</span>}
        </div>
        <div className="doc-head__actions">
          {edits && !employee.left_on && <button type="button" className="btn btn--primary" onClick={() => setOpen("salary")}>{t(salaries.length ? "sal.change" : "sal.first")}</button>}
          {can(session.user, "payroll.advance.create") && !employee.left_on && <button type="button" className="btn btn--outline" onClick={() => setOpen("advance")}>{t("adv.new")}</button>}
          {edits && <button type="button" className="btn btn--outline" onClick={() => setOpen("edit")}>{t("ui.edit")}</button>}
          {edits && !payslips.length && !advances.length && <button type="button" className="btn btn--outline btn--outline-danger" onClick={() => setOpen("delete")}>{t("ui.delete")}</button>}
        </div>
      </div>
      <dl className="facts facts--page">
        <div><dt>{t("sal.monthly")}</dt><dd>{employee.monthly_salary ? money(employee.monthly_salary) : <span className="warn-text">{t("sal.none")}</span>}</dd></div>
        <div><dt>{t("emp.owes")}</dt><dd>{money(employee.owes)}</dd></div>
        <div><dt>{t("ui.branch")}</dt><dd><bdi>{employee.branch_name}</bdi></dd></div>
        <div><dt>{t("emp.hired")}</dt><dd>{isoDateText(employee.hired_on, lang)}</dd></div>
        <div><dt>{t("ui.phone")}</dt><dd>{employee.phone ? <bdi className="num">{employee.phone}</bdi> : orBlank("")}</dd></div>
      </dl>

      <div className="panel">
        <h2 className="panel__title">{t("sal.history")}</h2>
        {salaries.length ? (
          <div className="lines lines--read run-lines">
            <table aria-label={t("sal.history")}>
              <thead><tr><th scope="col">{t("sal.from")}</th>{PARTS.map((part) => <th key={part} scope="col" className="num-col lines__price">{t("sal." + part)}</th>)}<th scope="col" className="num-col lines__price">{t("sal.total")} ({cur})</th><th scope="col" className="lines__price"><span className="sr-only">{t("sales.c.actions")}</span></th></tr></thead>
              <tbody>
                {salaries.map((s) => (
                  <tr key={s.id}>
                    <th scope="row">{monthText(s.effective_from, lang)} {s === now && <span className="status status--posted">{t("sal.now")}</span>}</th>
                    {PARTS.map((part) => <td key={part} data-label={t("sal." + part)} className="num-col">{toCents(s[part]) ? <span className="num">{decimalText(s[part])}</span> : orBlank("")}</td>)}
                    <td data-label={t("sal.total")} className="num-col"><b className="num">{decimalText(s.total)}</b></td>
                    <td className="num-col">{edits && !s.is_used && <RowActions name={monthText(s.effective_from, lang)} onDelete={() => setOpen({ drop: s })} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="fld__hint">{t("sal.empty")}</p>
        )}
      </div>

      {advances.length > 0 && (
        <div className="panel">
          <h2 className="panel__title">{t("nav.advances")}</h2>
          <ul className="adv-list">
            {advances.map((a) => (
              <li key={a.id}>
                <Link className="ref-link" to={`${ADVANCES}/${a.id}`}><span className="num">{a.number}</span></Link>
                <span className="adv-list__when">{isoDateText(a.date, lang)}</span>
                <Progress advance={a} />
                <PayBadge kind="adv" status={a.status} settled={a.status === "paid" && toCents(a.balance) === 0n} />
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="panel">
        <h2 className="panel__title">{t("slip.all")}</h2>
        {payslips.length ? (
          <div className="lines lines--read run-lines">
            <table aria-label={t("slip.all")}>
              <thead><tr><th scope="col">{t("run.month")}</th><th scope="col" className="num-col lines__price">{t("run.due")}</th><th scope="col" className="num-col lines__price">{t("run.addition")}</th><th scope="col" className="num-col lines__price">{t("run.deduction")}</th><th scope="col" className="num-col lines__price">{t("run.advance")}</th><th scope="col" className="num-col lines__price">{t("run.net")} ({cur})</th><th scope="col" className="lines__price"><span className="sr-only">{t("sales.c.actions")}</span></th></tr></thead>
              <tbody>
                {payslips.map((s) => (
                  <tr key={s.id}>
                    <th scope="row"><Link className="ref-link" to={`${PAYROLL}/${s.run}`}>{monthText(s.month, lang)}</Link></th>
                    {(["due", "addition", "deduction", "advance"] as const).map((f) => <td key={f} data-label={t("run." + f)} className="num-col">{toCents(s[f]) ? <span className="num">{decimalText(s[f])}</span> : orBlank("")}</td>)}
                    <td data-label={t("run.net")} className="num-col"><b className="num">{decimalText(s.net)}</b></td>
                    <td className="num-col"><button type="button" className="link-btn" onClick={() => setOpen({ print: s })}>{t("print.button")}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="fld__hint">{t("slip.empty")}</p>
        )}
        {employee.notes && <><h3 className="fld__label detail__notes">{t("ui.notes")}</h3><p className="doc-notes" dir="auto">{employee.notes}</p></>}
      </div>

      <DocumentFoot on="employee" id={employee.id} canAdd={can(session.user, "payroll.employee.create")} />

      {open === "edit" && <EmployeeDialog session={session} employee={employee} onDone={reload} onClose={close} />}
      {open === "salary" && <SalaryDialog employee={employee} now={salaries[0]} first={first} onDone={reload} onClose={close} />}
      {open === "advance" && <AdvanceDialog employee={employee} onDone={(a) => navigate(`${ADVANCES}/${a.id}`)} onClose={close} />}
      {open === "delete" && <DeleteDialog path={at(EMPLOYEES, employee.id)} name={employee.name} body={t("emp.drop.body")} onDone={() => navigate(EMPLOYEES, { replace: true })} onClose={close} />}
      {which && "drop" in which && <DeleteDialog path={`${at(EMPLOYEES, employee.id)}salaries/${which.drop.id}/`} name={monthText(which.drop.effective_from, lang)} body={t("sal.drop.body")} onDone={reload} onClose={close} />}
      {which && "print" in which && <PayslipSheets month={which.print.month} branch={employee.branch_name} lines={[which.print]} onDone={close} />}
    </>
  );
}

/** How much of an advance came back. */
export function Progress({ advance: a }: { advance: Pick<Advance, "amount" | "repaid" | "status"> }) {
  const { t } = useI18n();
  const paid = a.status === "paid";
  const part = Number(a.repaid) / Number(a.amount);
  return (
    <span className="progress">
      <span className="num">{decimalText(a.amount)}</span>
      {paid && <><span className="progress__bar" aria-hidden="true"><span style={{ inlineSize: `${part * 100}%` }} /></span><span className="progress__text">{t("adv.repaid", { n: decimalText(a.repaid) })}</span></>}
    </span>
  );
}
