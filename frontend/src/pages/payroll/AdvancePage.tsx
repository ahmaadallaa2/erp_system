import { useCallback, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { orBlank } from "../../components/ui/badges";
import { DeleteDialog } from "../../components/ui/DeleteDialog";
import { ConfirmDialog } from "../../components/ui/Dialog";
import { PageShell } from "../../components/ui/PageShell";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { useToast } from "../../components/ui/Toast";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { momentText } from "../../lib/dates";
import { decimalText, toCents } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { errorText } from "../../lib/serverText";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { isoDateText } from "../invoices/lib/data";
import { AdvanceDialog } from "./AdvanceDialog";
import { MoneyDialog } from "./MoneyDialog";
import { PayBadge } from "./PayBadge";
import { Steps, type Step } from "./Steps";
import { ADVANCES, at, EMPLOYEES, monthText, PAYROLL, type AdvanceDetail, type Repayment } from "./payroll";
import "./payroll.css";
import { DocumentFoot } from "../../components/documents/DocumentFoot";

export function AdvancePage({ session }: { session: Session }) {
  const { t } = useI18n();
  const { id = "" } = useParams();
  const { status, data, forbidden, missing, reload } = useRemote<AdvanceDetail | null>(useCallback(() => api.get<AdvanceDetail>(at(ADVANCES, id)), [id]), null, true);
  return (
    <PageShell session={session} active="advances" title={data ? t("adv.title", { no: data.number }) : t("nav.advances")} back={{ to: ADVANCES, label: t("nav.advances") }}>
      {status === "error" ? <ErrorState forbidden={forbidden} missing={missing} retry={reload} /> : data ? <Advance session={session} a={data} reload={reload} /> : <LoadingCard />}
    </PageShell>
  );
}

type Open = "approve" | "reject" | "pay" | "repay" | "cancel" | "edit" | "delete" | { undo: Repayment } | null;

function Advance({ session, a, reload }: { session: Session; a: AdvanceDetail; reload: () => Promise<void> }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);
  const may = (action: string) => can(session.user, "payroll.advance." + action);
  const cur = currencyLabel(t);
  const money = (value: string) => <><span className="num">{decimalText(value)}</span> {cur}</>;
  const { status, number: no } = a;
  const waits = status === "requested";
  const settled = status === "paid" && toCents(a.balance) === 0n;
  const dead = status === "rejected" || status === "cancelled";
  const undo = open && typeof open === "object" ? open.undo : null;

  const steps: Step[] = [
    { key: "asked", label: t("adv.way.asked"), by: a.created_by_name, when: isoDateText(a.date, lang), state: "done" },
    { key: "approved", label: t(status === "rejected" ? "adv.s.rejected" : "adv.way.approved"), by: a.decided_by_name, when: a.decided_at ? momentText(a.decided_at, lang) : undefined, state: status === "rejected" ? "stopped" : a.decided_at ? "done" : waits ? "now" : "later" },
    { key: "paid", label: t("adv.way.paid"), by: a.paid_by_name, when: a.paid_on ? isoDateText(a.paid_on, lang) : undefined, state: a.paid_on ? "done" : status === "approved" ? "now" : "later" },
    status === "cancelled"
      ? { key: "cancelled", label: t("status.v.cancelled"), when: a.cancelled_at ? momentText(a.cancelled_at, lang) : undefined, state: "stopped" }
      : { key: "settled", label: t("adv.way.settled"), when: settled ? isoDateText(a.repayments[a.repayments.length - 1].date, lang) : undefined, state: settled ? "done" : status === "paid" ? "now" : "later" },
  ];
  const act = (action: "approve" | "reject" | "cancel") => async (reason: string) => {
    await api.post(`${at(ADVANCES, a.id)}${action}/`, { reason });
    toast(t(`adv.${action}.done`, { no }));
    await reload();
  };
  const facts = (
    <dl className="facts facts--dialog">
      <div><dt>{t("adv.employee")}</dt><dd><bdi>{a.employee_name}</bdi></dd></div>
      <div><dt>{t("pay.amount")}</dt><dd>{money(a.amount)}</dd></div>
      <div><dt>{t("adv.instalment")}</dt><dd>{money(a.instalment)}</dd></div>
      {a.employee_money && <div><dt>{t("sal.monthly")}</dt><dd>{a.employee_money.monthly_salary ? money(a.employee_money.monthly_salary) : t("sal.none")}</dd></div>}
      {a.employee_money && <div><dt>{t("adv.owesNow")}</dt><dd>{money(a.employee_money.owes)}</dd></div>}
    </dl>
  );

  return (
    <>
      <div className="doc-head">
        <div className="doc-head__badges"><PayBadge kind="adv" status={status} settled={settled} /></div>
        <div className="doc-head__actions">
          {waits && may("approve") && <button type="button" className="btn btn--primary" onClick={() => setOpen("approve")}>{t("own.approve")}</button>}
          {waits && may("approve") && <button type="button" className="btn btn--outline" onClick={() => setOpen("reject")}>{t("adv.reject")}</button>}
          {status === "approved" && may("pay") && <button type="button" className="btn btn--primary" onClick={() => setOpen("pay")}>{t("adv.pay")}</button>}
          {status === "paid" && !settled && may("pay") && <button type="button" className="btn btn--primary" onClick={() => setOpen("repay")}>{t("adv.repay")}</button>}
          {waits && may("edit") && <button type="button" className="btn btn--outline" onClick={() => setOpen("edit")}>{t("ui.edit")}</button>}
          {waits && may("delete") && <button type="button" className="btn btn--outline btn--outline-danger" onClick={() => setOpen("delete")}>{t("ui.delete")}</button>}
          {!waits && !dead && !a.repayments.length && may("approve") && <button type="button" className="btn btn--outline btn--outline-danger" onClick={() => setOpen("cancel")}>{t("adv.cancel")}</button>}
        </div>
      </div>
      <Steps label={t("adv.way")} steps={steps} />
      {waits && !may("approve") && <p className="note">{t("own.waits.admin")}</p>}
      {status === "approved" && !may("pay") && <p className="note">{t("adv.waits.pay")}</p>}
      {a.decision_note && <p className="note">{t(status === "rejected" ? "adv.rejectedWhy" : "adv.noted")} <bdi>{a.decision_note}</bdi></p>}
      {status === "cancelled" && a.cancellation_reason && <p className="note">{t("doc.reason")} <bdi>{a.cancellation_reason}</bdi></p>}

      <div className="panel">
        <p className="big-amount">{money(a.amount)}</p>
        {status === "paid" && (
          <div className="payback">
            <span className="payback__bar" aria-hidden="true"><span style={{ inlineSize: `${(Number(a.repaid) / Number(a.amount)) * 100}%` }} /></span>
            <p><span>{t("adv.repaid.label")} <b>{money(a.repaid)}</b></span><span>{t("adv.left")} <b>{money(a.balance)}</b></span></p>
          </div>
        )}
        <dl className="detail">
          <div><dt>{t("adv.employee")}</dt><dd>{can(session.user, "payroll.employee.view") ? <Link className="ref-link" to={`${EMPLOYEES}/${a.employee}`}><bdi>{a.employee_name}</bdi></Link> : <bdi>{a.employee_name}</bdi>}</dd></div>
          <div><dt>{t("ui.branch")}</dt><dd><bdi>{a.branch_name}</bdi></dd></div>
          <div><dt>{t("adv.instalment")}</dt><dd>{money(a.instalment)}</dd></div>
          <div><dt>{t("adv.first")}</dt><dd>{monthText(a.first_month, lang)}</dd></div>
          {a.employee_money && <div><dt>{t("sal.monthly")}</dt><dd>{a.employee_money.monthly_salary ? money(a.employee_money.monthly_salary) : t("sal.none")}</dd></div>}
          {a.employee_money && !dead && <div><dt>{t("adv.owesNow")}</dt><dd>{money(a.employee_money.owes)}</dd></div>}
          {a.account_name && <div><dt>{t("own.move.from")}</dt><dd><bdi>{a.account_name}</bdi></dd></div>}
          {a.journal_entry && can(session.user, "accounting.journal_entry.view") && <div><dt>{t("je.entry")}</dt><dd><Link className="ref-link" to={"/journal/" + a.journal_entry}>{t("sales.toast.entry")}</Link></dd></div>}
        </dl>
        {a.reason && <><h2 className="fld__label detail__notes">{t("adv.reason")}</h2><p className="doc-notes" dir="auto">{a.reason}</p></>}
      </div>

      {a.repayments.length > 0 && (
        <div className="panel">
          <h2 className="panel__title">{t("adv.repayments")}</h2>
          <div className="lines lines--read">
            <table aria-label={t("adv.repayments")}>
              <thead><tr><th scope="col" className="lines__price">{t("sales.c.date")}</th><th scope="col">{t("adv.how")}</th><th scope="col" className="num-col lines__price">{t("pay.amount")} ({cur})</th><th scope="col" className="lines__price"><span className="sr-only">{t("sales.c.actions")}</span></th></tr></thead>
              <tbody>
                {a.repayments.map((r) => (
                  <tr key={r.id}>
                    <td data-label={t("sales.c.date")}>{isoDateText(r.date, lang)}</td>
                    <th scope="row">{r.month ? (can(session.user, "payroll.run.view") ? <Link className="ref-link" to={`${PAYROLL}/${r.run}`}>{t("adv.from", { month: monthText(r.month, lang) })}</Link> : t("adv.from", { month: monthText(r.month, lang) })) : <>{t("adv.cash")} (<bdi>{r.account_name}</bdi>)</>}</th>
                    <td data-label={t("pay.amount")} className="num-col"><span className="num">{decimalText(r.amount)}</span></td>
                    <td className="num-col">{!r.month && may("approve") ? <button type="button" className="link-btn" onClick={() => setOpen({ undo: r })}>{t("ui.cancel")}</button> : orBlank("")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <DocumentFoot on="advance" id={a.id} canAdd={may("create")} />

      {(open === "approve" || open === "reject" || open === "cancel") && (
        <ConfirmDialog
          title={t(`adv.${open}.title`, { no })}
          body={<p>{t(`adv.${open}.body`)}</p>}
          confirmLabel={t(open === "approve" ? "own.approve" : open === "reject" ? "adv.reject" : "adv.cancel")}
          danger={open !== "approve"}
          reasonLabel={t(open === "reject" ? "adv.reject.reason" : open === "cancel" ? "doc.cancel.reason" : "adv.approve.note")}
          reasonRequired={open === "reject"}
          errorOf={(e) => errorText(t, e)}
          onConfirm={act(open)}
          onClose={close}
        >
          {open === "approve" && facts}
        </ConfirmDialog>
      )}
      {undo && (
        <ConfirmDialog
          title={t("adv.undo.title")}
          body={<p>{t("adv.undo.body")}</p>}
          confirmLabel={t("adv.undo")}
          danger
          errorOf={(e) => errorText(t, e)}
          onConfirm={async () => {
            await api.post(`${at(ADVANCES, a.id)}repayments/${undo.id}/cancel/`);
            toast(t("adv.undo.done"));
            await reload();
          }}
          onClose={close}
        />
      )}
      {open === "pay" && <MoneyDialog title={t("adv.pay.title", { name: a.employee_name })} path={at(ADVANCES, a.id) + "pay/"} amount={a.amount} accountLabel={t("own.move.from")} saveLabel={t("adv.pay")} done={t("adv.pay.done", { no })} onDone={reload} onClose={close} />}
      {open === "repay" && <MoneyDialog title={t("adv.repay.title", { name: a.employee_name })} path={at(ADVANCES, a.id) + "repay/"} most={a.balance} accountLabel={t("own.move.into")} saveLabel={t("adv.repay")} done={t("adv.repay.done")} onDone={reload} onClose={close} />}
      {open === "edit" && <AdvanceDialog advance={a} onDone={reload} onClose={close} />}
      {open === "delete" && <DeleteDialog path={at(ADVANCES, a.id)} name={no} body={t("own.delete.body")} onDone={() => navigate(ADVANCES, { replace: true })} onClose={close} />}
    </>
  );
}
