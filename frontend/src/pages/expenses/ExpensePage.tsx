import { useCallback, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { StatusBadge } from "../../components/documents/status";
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
import { EXPENSES, EXPENSES_PATH, type Expense } from "./expense";
import { DocumentFoot } from "../../components/documents/DocumentFoot";

export function ExpensePage({ session }: { session: Session }) {
  const { t } = useI18n();
  const { id = "" } = useParams();
  const { status, data, forbidden, missing, reload } = useRemote<Expense | null>(useCallback(() => api.get<Expense>(`${EXPENSES_PATH}${id}/`), [id]), null, true);
  return (
    <PageShell session={session} active="expenses" title={data ? t("exp.title", { no: data.number }) : t("nav.expenses")} back={{ to: EXPENSES, label: t("nav.expenses") }}>
      {status === "error" ? <ErrorState forbidden={forbidden} missing={missing} retry={reload} /> : data ? <ExpenseView session={session} doc={data} reload={reload} /> : <LoadingCard />}
    </PageShell>
  );
}

function ExpenseView({ session, doc, reload }: { session: Session; doc: Expense; reload: () => Promise<void> }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const may = (action: string) => can(session.user, "accounting.expense." + action);
  const draft = doc.status === "draft";
  const [open, setOpen] = useState<"post" | "cancel" | "delete" | null>(() => (draft && may("post") && (location.state as { post?: boolean } | null)?.post ? "post" : null));
  const path = `${EXPENSES_PATH}${doc.id}/`;
  const no = doc.number;
  const amount = <><span className="num">{decimalText(doc.amount)}</span> {currencyLabel(t)}</>;
  const close = () => {
    setOpen(null);
    if (location.state) navigate(location.pathname, { replace: true, state: null });
  };
  const act = (step: "post" | "cancel") => async (reason?: string) => {
    await api.post(`${path}${step}/`, step === "cancel" ? { cancellation_reason: reason } : undefined);
    toast(t("exp.toast." + step, { no }));
    await reload();
  };
  return (
    <>
      <div className="doc-head">
        <div className="doc-head__badges"><StatusBadge voucher status={doc.status} /></div>
        <div className="doc-head__actions">
          {draft && may("post") && <button type="button" className="btn btn--primary" onClick={() => setOpen("post")}>{t("sales.post")}</button>}
          {draft && may("edit") && <Link className="btn btn--outline" to={`${EXPENSES}/${doc.id}/edit`}>{t("ui.edit")}</Link>}
          {draft && may("delete") && <button type="button" className="btn btn--outline btn--outline-danger" onClick={() => setOpen("delete")}>{t("ui.delete")}</button>}
          {doc.status === "posted" && may("cancel") && <button type="button" className="btn btn--outline btn--outline-danger" onClick={() => setOpen("cancel")}>{t("exp.cancel")}</button>}
        </div>
      </div>
      {doc.status === "cancelled" && (
        <p className="note">
          {t("doc.cancelledOn", { when: doc.cancelled_at ? momentText(doc.cancelled_at, lang) : "" })}
          {doc.cancellation_reason && <> {t("doc.reason")} <bdi>{doc.cancellation_reason}</bdi></>}
        </p>
      )}
      <div className="panel">
        <p className="big-amount">{amount}</p>
        <dl className="detail">
          <div><dt>{t("exp.account")}</dt><dd><bdi>{doc.account_name}</bdi></dd></div>
          {doc.cost_center_name && <div><dt>{t("cc.one")}</dt><dd><bdi>{doc.cost_center_name}</bdi></dd></div>}
          <div><dt>{t("exp.from")}</dt><dd><bdi>{doc.paid_from_name}</bdi></dd></div>
          <div><dt>{t("sales.c.date")}</dt><dd>{isoDateText(doc.date, lang)}</dd></div>
          <div><dt>{t("ui.branch")}</dt><dd><bdi>{doc.branch_name}</bdi></dd></div>
          {toCents(doc.tax_amount) > 0n && <div><dt>{t("vat.included")}</dt><dd><span className="num">{decimalText(doc.tax_amount)}</span> {currencyLabel(t)}</dd></div>}
          {doc.payee && <div><dt>{t("exp.payee")}</dt><dd><bdi>{doc.payee}</bdi></dd></div>}
          {doc.reference && <div><dt>{t("pay.reference")}</dt><dd><bdi>{doc.reference}</bdi></dd></div>}
          {doc.journal_entry && can(session.user, "accounting.journal_entry.view") && <div><dt>{t("je.entry")}</dt><dd><Link className="ref-link" to={"/journal/" + doc.journal_entry}>{t("sales.toast.entry")}</Link></dd></div>}
          {doc.posted_at && <div><dt>{t("doc.postedOn")}</dt><dd>{momentText(doc.posted_at, lang)}</dd></div>}
        </dl>
        {doc.notes && <><h2 className="fld__label detail__notes">{t("ui.notes")}</h2><p className="doc-notes" dir="auto">{doc.notes}</p></>}
      </div>
      <DocumentFoot on="expense" id={doc.id} canAdd={may("create")} />
      {(open === "post" || open === "cancel") && (
        <ConfirmDialog
          title={t(`exp.${open}.title`, { no })}
          body={<><p>{t(`exp.${open}.body`)}</p><p>{t(open === "post" ? "doc.post.final" : "doc.cancel.final")}</p></>}
          confirmLabel={t(open === "post" ? "sales.post" : "exp.cancel")}
          danger={open === "cancel"}
          reasonLabel={open === "cancel" ? t("doc.cancel.reason") : undefined}
          errorOf={(e) => errorText(t, e)}
          onConfirm={act(open)}
          onClose={close}
        >
          {open === "post" && (
            <dl className="facts facts--dialog">
              <div><dt>{t("exp.account")}</dt><dd><bdi>{doc.account_name}</bdi></dd></div>
              <div><dt>{t("pay.amount")}</dt><dd>{amount}</dd></div>
              <div><dt>{t("exp.from")}</dt><dd><bdi>{doc.paid_from_name}</bdi></dd></div>
            </dl>
          )}
        </ConfirmDialog>
      )}
      {open === "delete" && <DeleteDialog path={path} name={no} body={t("doc.delete.body")} onDone={() => navigate(EXPENSES, { replace: true })} onClose={close} />}
    </>
  );
}
