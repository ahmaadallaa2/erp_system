import { useCallback, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { orBlank } from "../../components/ui/badges";
import { DeleteDialog } from "../../components/ui/DeleteDialog";
import { ConfirmDialog } from "../../components/ui/Dialog";
import { NumberField, TextField, useForm, type Errors } from "../../components/ui/form";
import { ReportTools } from "../../components/ui/exports";
import { PageShell } from "../../components/ui/PageShell";
import { RecordDialog } from "../../components/ui/RecordDialog";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { useToast } from "../../components/ui/Toast";
import "../../components/ui/stage.css";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { momentText } from "../../lib/dates";
import { decimalText, inputText, isDecimal, toCents } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { errorText } from "../../lib/serverText";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { isoDateText } from "../invoices/lib/data";
import { MoneyDialog } from "./MoneyDialog";
import { PayBadge } from "./PayBadge";
import { PayslipSheets, RunSheet } from "./PayslipSheets";
import { Steps, type Step } from "./Steps";
import { at, EMPLOYEES, monthText, PAYROLL, type Run, type RunLine } from "./payroll";
import "./payroll.css";

/** The payroll of one branch and one month: every employee, the way to approval, and the payment. */
export function RunPage({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  const { id = "" } = useParams();
  const { status, data, forbidden, missing, reload } = useRemote<Run | null>(useCallback(() => api.get<Run>(at(PAYROLL, id)), [id]), null, true);
  return (
    <PageShell session={session} active="payroll" title={data ? t("run.title", { month: monthText(data.month, lang), branch: data.branch_name }) : t("nav.payroll")} back={{ to: PAYROLL, label: t("nav.payroll") }}>
      {status === "error" ? <ErrorState forbidden={forbidden} missing={missing} retry={reload} /> : data ? <Payroll session={session} run={data} reload={reload} /> : <LoadingCard />}
    </PageShell>
  );
}

const STEPS = { submit: "run.submit", approve: "own.approve", return: "run.return", cancel: "run.cancel", "cancel-payment": "run.cancelPayment" } as const;
type StepName = keyof typeof STEPS;
type Open = StepName | "pay" | "delete" | "sheet" | "slips" | { line: RunLine } | { slip: RunLine } | null;
const TOTALS = ["due", "addition", "deduction", "advance", "net"] as const;

function Payroll({ session, run, reload }: { session: Session; run: Run; reload: () => Promise<void> }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const [open, setOpen] = useState<Open>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const table = useRef<HTMLDivElement>(null);
  const may = (action: string) => can(session.user, "payroll.run." + action);
  const { status, number: no, totals } = run;
  const draft = status === "draft";
  const edits = draft && may("edit");
  const books = can(session.user, "accounting.journal_entry.view");
  const cur = currencyLabel(t);
  const money = (value: string) => <><span className="num">{decimalText(value)}</span> {cur}</>;
  const path = at(PAYROLL, run.id);
  const which = open && typeof open === "object" ? open : null;
  const step = typeof open === "string" && open in STEPS ? (open as StepName) : null;
  const flagged = run.lines.filter((l) => l.warnings.length);

  const steps: Step[] = [
    { key: "draft", label: t("run.way.written"), by: run.created_by_name, when: momentText(run.created_at, lang), state: draft ? "now" : "done" },
    { key: "submitted", label: t("run.way.sent"), by: run.submitted_by_name, when: run.submitted_at ? momentText(run.submitted_at, lang) : undefined, state: draft || !run.submitted_at ? (run.approved_at ? "done" : "later") : "done" },
    { key: "approved", label: t("run.way.approved"), by: run.approved_by_name, when: run.approved_at ? momentText(run.approved_at, lang) : undefined, state: run.approved_at ? "done" : status === "submitted" ? "now" : "later" },
    status === "cancelled"
      ? { key: "cancelled", label: t("status.v.cancelled"), when: run.cancelled_at ? momentText(run.cancelled_at, lang) : undefined, state: "stopped" }
      : { key: "paid", label: t("run.way.paid"), by: run.paid_by_name, when: run.paid_on ? isoDateText(run.paid_on, lang) : undefined, state: status === "paid" ? "done" : status === "approved" ? "now" : "later" },
  ];
  const refresh = async () => {
    setFailed(null);
    try {
      await api.post(path + "refresh/");
      toast(t("run.refreshed"));
      await reload();
    } catch (e) {
      setFailed(errorText(t, e));
    }
  };

  return (
    <>
      <div className="doc-head">
        <div className="doc-head__badges"><PayBadge kind="run" status={status} /><span className="num">{no}</span></div>
        <div className="doc-head__actions">
          {status === "submitted" && may("approve") && <button type="button" className="btn btn--primary" onClick={() => setOpen("approve")}>{t("own.approve")}</button>}
          {status === "submitted" && may("approve") && <button type="button" className="btn btn--outline" onClick={() => setOpen("return")}>{t("run.return")}</button>}
          {edits && <button type="button" className="btn btn--primary" onClick={() => setOpen(may("approve") ? "approve" : "submit")}>{t(may("approve") ? "own.approve" : "run.submit")}</button>}
          {status === "approved" && may("pay") && <button type="button" className="btn btn--primary" onClick={() => setOpen("pay")}>{t("run.pay")}</button>}
          {edits && <button type="button" className="btn btn--outline" onClick={refresh}>{t("run.refresh")}</button>}
          {!draft && status !== "cancelled" && <button type="button" className="btn btn--outline" onClick={() => setOpen("slips")}>{t("slip.print")}</button>}
          <button type="button" className="btn btn--outline" onClick={() => setOpen("sheet")}>{t("print.button")}</button>
          {edits && <button type="button" className="btn btn--outline btn--outline-danger" onClick={() => setOpen("delete")}>{t("ui.delete")}</button>}
          {status === "approved" && may("approve") && <button type="button" className="btn btn--outline btn--outline-danger" onClick={() => setOpen("cancel")}>{t("run.cancel")}</button>}
          {status === "paid" && may("approve") && <button type="button" className="btn btn--outline btn--outline-danger" onClick={() => setOpen("cancel-payment")}>{t("run.cancelPayment")}</button>}
        </div>
      </div>
      <Steps label={t("run.way")} steps={steps} />
      {failed && <p className="alert" role="alert">{failed}</p>}
      {run.returned_note && draft && <p className="note">{t("run.returnedWhy")} <bdi>{run.returned_note}</bdi></p>}
      {status === "submitted" && !may("approve") && <p className="note">{t("own.waits.admin")}</p>}
      {status === "cancelled" && run.cancellation_reason && <p className="note">{t("doc.reason")} <bdi>{run.cancellation_reason}</bdi></p>}
      {run.missing.length > 0 && <p className="note">{t("run.missing")} {run.missing.map((p, i) => <span key={p.id}>{i > 0 && t("ui.comma")}<Link className="ref-link" to={`${EMPLOYEES}/${p.id}`}><bdi>{p.name}</bdi></Link></span>)}</p>}
      {flagged.length > 0 && (draft || status === "submitted") && (
        <ul className="note">
          {flagged.map((l) => <li key={l.id}><bdi>{l.employee_name}</bdi>: {l.warnings.map((w) => t("run.warn." + w)).join(" ")}</li>)}
        </ul>
      )}

      <dl className="facts facts--page run-totals">
        {TOTALS.map((f) => <div key={f} className={f === "net" ? "is-net" : undefined}><dt>{t("run." + f)}</dt><dd>{money(totals[f])}</dd></div>)}
      </dl>

      <div className="panel">
        <div className="panel__head">
          <h2 className="panel__title">{t("nav.employees")}</h2>
          <ReportTools title={t("run.sheet")} about={[t("run.title", { month: monthText(run.month, lang), branch: run.branch_name })]} of={table} prints={false} />
        </div>
        <div className="lines lines--read run-lines" ref={table}>
          <table aria-label={t("nav.employees")}>
            <thead><tr><th scope="col">{t("adv.employee")}</th><th scope="col" className="num-col run-lines__days">{t("run.days")}</th>{TOTALS.map((f) => <th key={f} scope="col" className="num-col lines__price">{t("run." + f)}</th>)}<th scope="col" className="run-lines__do"><span className="sr-only">{t("sales.c.actions")}</span></th></tr></thead>
            <tbody>
              {run.lines.map((l) => (
                <tr key={l.id} className={l.warnings.length ? "is-flagged" : undefined}>
                  <th scope="row"><Link className="ref-link" to={`${EMPLOYEES}/${l.employee}`}><bdi>{l.employee_name}</bdi></Link>{l.job_title && <span className="run-lines__sub"><bdi>{l.job_title}</bdi></span>}</th>
                  <td data-label={t("run.days")} className={"num-col" + (l.days < 30 ? " is-short" : "")}><span className="num">{l.days}</span></td>
                  <td data-label={t("run.due")} className="num-col"><span className="num">{decimalText(l.due)}</span></td>
                  <td data-label={t("run.addition")} className="num-col">{toCents(l.addition) ? <><span className="num">{decimalText(l.addition)}</span><span className="run-lines__sub"><bdi>{l.addition_note}</bdi></span></> : orBlank("")}</td>
                  <td data-label={t("run.deduction")} className="num-col">{toCents(l.deduction) ? <><span className="num">{decimalText(l.deduction)}</span><span className="run-lines__sub"><bdi>{l.deduction_note}</bdi></span></> : orBlank("")}</td>
                  <td data-label={t("run.advance")} className="num-col">{toCents(l.advance) ? <span className="num">{decimalText(l.advance)}</span> : orBlank("")}</td>
                  <td data-label={t("run.net")} className="num-col"><b className="num">{decimalText(l.net)}</b></td>
                  <td className="num-col">{edits ? <button type="button" className="link-btn" aria-label={`${t("ui.edit")} ${l.employee_name}`} onClick={() => setOpen({ line: l })}>{t("ui.edit")}</button> : status === "approved" || status === "paid" ? <button type="button" className="link-btn" aria-label={`${t("slip.one")} ${l.employee_name}`} onClick={() => setOpen({ slip: l })}>{t("slip.one")}</button> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {(run.account_name || (books && run.journal_entry)) && (
          <dl className="detail detail--foot">
            {run.account_name && <div><dt>{t("own.move.from")}</dt><dd><bdi>{run.account_name}</bdi></dd></div>}
            {books && run.journal_entry && <div><dt>{t("run.entry")}</dt><dd><Link className="ref-link" to={"/journal/" + run.journal_entry}>{t("sales.toast.entry")}</Link></dd></div>}
            {books && run.payment_entry && <div><dt>{t("run.entry.paid")}</dt><dd><Link className="ref-link" to={"/journal/" + run.payment_entry}>{t("sales.toast.entry")}</Link></dd></div>}
          </dl>
        )}
      </div>

      {step && (
        <ConfirmDialog
          title={t(`run.${step}.title`, { month: monthText(run.month, lang) })}
          body={<p>{t(`run.${step}.body`)}</p>}
          confirmLabel={t(STEPS[step])}
          danger={step.startsWith("cancel")}
          reasonLabel={step === "return" ? t("run.return.reason") : step.startsWith("cancel") ? t("doc.cancel.reason") : undefined}
          reasonRequired={step === "return"}
          errorOf={(e) => errorText(t, e)}
          onConfirm={async (reason) => {
            await api.post(`${path}${step}/`, step === "submit" || step === "approve" ? undefined : { reason });
            toast(t(`run.${step}.done`));
            await reload();
          }}
          onClose={close}
        >
          {step === "approve" && <dl className="facts facts--dialog"><div><dt>{t("nav.employees")}</dt><dd>{run.employees}</dd></div><div><dt>{t("run.cost")}</dt><dd>{money(run.cost)}</dd></div><div><dt>{t("run.net")}</dt><dd>{money(run.net)}</dd></div></dl>}
        </ConfirmDialog>
      )}
      {open === "pay" && <MoneyDialog title={t("run.pay.title", { month: monthText(run.month, lang) })} path={path + "pay/"} amount={run.net} accountLabel={t("own.move.from")} saveLabel={t("run.pay")} done={t("run.pay.done")} onDone={reload} onClose={close} />}
      {open === "delete" && <DeleteDialog path={path} name={no} body={t("run.delete.body")} onDone={() => navigate(PAYROLL, { replace: true })} onClose={close} />}
      {open === "sheet" && <RunSheet run={run} onDone={close} />}
      {open === "slips" && <PayslipSheets month={run.month} branch={run.branch_name} lines={run.lines} onDone={close} />}
      {which && "slip" in which && <PayslipSheets month={run.month} branch={run.branch_name} lines={[which.slip]} onDone={close} />}
      {which && "line" in which && <LineDialog path={path} line={which.line} onDone={reload} onClose={close} />}
    </>
  );
}

/** What is different about this month for one employee. */
function LineDialog({ path, line, onDone, onClose }: { path: string; line: RunLine; onDone: () => Promise<void>; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const cur = currencyLabel(t);
  const zero = (value: string) => (toCents(value) ? inputText(value) : "");
  const form = useForm(
    { days: String(line.days), addition: zero(line.addition), addition_note: line.addition_note, deduction: zero(line.deduction), deduction_note: line.deduction_note, advance: zero(line.advance) },
    (v) => {
      const e: Errors = {};
      if (!/^\d{1,2}$/.test(v.days) || Number(v.days) > 30) e.days = t("srv.run.days");
      for (const f of ["addition", "deduction", "advance"] as const) if (v[f] && !isDecimal(v[f])) e[f] = t("srv.number");
      for (const f of ["addition", "deduction"] as const) if (!e[f] && v[f] && toCents(v[f]) > 0n && !v[`${f}_note`].trim()) e[`${f}_note`] = t("srv.run.note");
      if (!e.advance && v.advance && line.owes !== null && toCents(v.advance) > toCents(line.owes)) e.advance = t("srv.adv.left", { 1: decimalText(line.owes) });
      return e;
    }
  );
  const { values: v, set, errors: e } = form;
  const owes = line.owes !== null && toCents(line.owes) > 0n;
  return (
    <RecordDialog
      title={line.employee_name}
      form={form}
      onSave={async (values) => {
        await api.patch(path + "lines/", { lines: [{ ...values, id: line.id, days: Number(values.days), addition: values.addition || "0", deduction: values.deduction || "0", advance: values.advance || "0" }] });
        toast(t("doc.saved"));
        await onDone();
      }}
      onClose={onClose}
    >
      <NumberField label={t("run.days")} required value={v.days} error={e.days} hint={t("run.days.hint", { salary: decimalText(line.salary) })} onChange={(days) => set({ days })} />
      {owes || toCents(line.advance) ? <NumberField label={t("run.advance")} suffix={cur} value={v.advance} error={e.advance} hint={t("run.advance.hint", { n: decimalText(line.owes ?? "0") })} onChange={(advance) => set({ advance })} /> : <span />}
      <NumberField label={t("run.addition")} suffix={cur} value={v.addition} error={e.addition} onChange={(addition) => set({ addition })} />
      <TextField label={t("run.addition.note")} maxLength={255} value={v.addition_note} error={e.addition_note} hint={t("run.addition.hint")} onChange={(addition_note) => set({ addition_note })} />
      <NumberField label={t("run.deduction")} suffix={cur} value={v.deduction} error={e.deduction} onChange={(deduction) => set({ deduction })} />
      <TextField label={t("run.deduction.note")} maxLength={255} value={v.deduction_note} error={e.deduction_note} hint={t("run.deduction.hint")} onChange={(deduction_note) => set({ deduction_note })} />
    </RecordDialog>
  );
}
