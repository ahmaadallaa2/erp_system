import { useCallback, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { StatusBadge } from "../../components/documents/status";
import { ConfirmDialog } from "../../components/ui/Dialog";
import { DeleteDialog } from "../../components/ui/DeleteDialog";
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
import { Allocations } from "./Allocations";
import { sideOf, titleKey, type Payment } from "./payment";
import { DocumentFoot } from "../../components/documents/DocumentFoot";

/** One receipt or payment, and the invoices it settles. */
export function PaymentPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const { id = "" } = useParams();
  const load = useCallback(() => api.get<Payment>(`/accounting/payments/${id}/`), [id]);
  const { status, data: payment, forbidden, missing, reload } = useRemote<Payment | null>(load, null, true);
  return (
    <PageShell session={session} active="payments" title={payment ? `${t(titleKey(payment.payment_type, payment.is_refund))} ${payment.voucher_number}` : t("nav.payments")} back={{ to: "/payments", label: t("nav.payments") }}>
      {status === "error" ? <ErrorState forbidden={forbidden} missing={missing} retry={reload} /> : payment ? <Voucher session={session} payment={payment} reload={reload} /> : <LoadingCard />}
    </PageShell>
  );
}

function Voucher({ session, payment, reload }: { session: Session; payment: Payment; reload: () => Promise<void> }) {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const location = useLocation();
  const side = sideOf(payment.payment_type, payment.is_refund);
  const cur = currencyLabel(t);
  const may = (action: string) => can(session.user, "accounting.payment." + action);
  const draft = payment.status === "draft";
  const posted = payment.status === "posted";
  const canPost = draft && may("post");
  const [open, setOpen] = useState<"post" | "cancel" | "delete" | null>(() => (canPost && (location.state as { post?: boolean } | null)?.post ? "post" : null));
  const path = `/accounting/payments/${payment.id}/`;
  const no = payment.voucher_number;
  const close = () => {
    setOpen(null);
    if (location.state) navigate(location.pathname + location.search, { replace: true, state: null });
  };
  const money = (amount: string) => <><span className="num">{decimalText(amount)}</span> {cur}</>;

  return (
    <>
      <div className="doc-head">
        <div className="doc-head__badges"><StatusBadge voucher status={payment.status} /></div>
        <div className="doc-head__actions">
          {canPost && <button type="button" className="btn btn--primary" onClick={() => setOpen("post")}>{t("sales.post")}</button>}
          {draft && may("edit") && <Link className="btn btn--outline" to={`/payments/${payment.id}/edit${location.search}`}>{t("ui.edit")}</Link>}
          {draft && may("delete") && <button type="button" className="btn btn--outline btn--outline-danger" onClick={() => setOpen("delete")}>{t("ui.delete")}</button>}
          {posted && may("cancel") && <button type="button" className="btn btn--outline btn--outline-danger" onClick={() => setOpen("cancel")}>{t("pay.cancel")}</button>}
        </div>
      </div>
      {payment.status === "cancelled" && (
        <p className="note">
          {t("doc.cancelledOn", { when: payment.cancelled_at ? momentText(payment.cancelled_at, lang) : "" })}
          {payment.cancellation_reason && <> {t("doc.reason")} <bdi>{payment.cancellation_reason}</bdi></>}
        </p>
      )}
      <div className="panel">
        <p className="big-amount">{money(payment.amount)}</p>
        <dl className="detail">
          <div><dt>{t("doc." + side)}</dt><dd><bdi>{payment.partner_name}</bdi></dd></div>
          <div><dt>{t("sales.c.date")}</dt><dd>{isoDateText(payment.date, lang)}</dd></div>
          {payment.cost_center_name && <div><dt>{t("cc.one")}</dt><dd><bdi>{payment.cost_center_name}</bdi></dd></div>}
          {payment.sales_rep_name && <div><dt>{t("rep.one")}</dt><dd><bdi>{payment.sales_rep_name}</bdi></dd></div>}
          <div><dt>{t("ui.branch")}</dt><dd><bdi>{payment.branch_name}</bdi></dd></div>
          <div><dt>{t("pay.method")}</dt><dd>{t("pay.m." + payment.payment_method)}</dd></div>
          <div><dt>{t(payment.payment_type === "inbound" ? "pay.account.in" : "pay.account.out")}</dt><dd><bdi>{payment.account_name}</bdi></dd></div>
          {payment.reference && <div><dt>{t("pay.reference")}</dt><dd><bdi>{payment.reference}</bdi></dd></div>}
          {payment.journal_entry_id && can(session.user, "accounting.journal_entry.view") && <div><dt>{t("je.entry")}</dt><dd><Link className="ref-link" to={"/journal/" + payment.journal_entry_id}>{t("sales.toast.entry")}</Link></dd></div>}
          {payment.posted_at && <div><dt>{t("doc.postedOn")}</dt><dd>{momentText(payment.posted_at, lang)}</dd></div>}
        </dl>
        {payment.notes && <><h2 className="fld__label detail__notes">{t("ui.notes")}</h2><p className="doc-notes" dir="auto">{payment.notes}</p></>}
      </div>

      {posted && !payment.is_refund && <Allocations session={session} payment={payment} onChanged={reload} />}
      {draft && !payment.is_refund && <p className="note">{t("pay.allocateAfter")}</p>}

      <DocumentFoot on="payment" id={payment.id} canAdd={can(session.user, "accounting.payment.create")} />
      {open === "post" && (
        <ConfirmDialog
          title={t("pay.post.title", { no })}
          body={<><p>{t((payment.is_refund ? "pay.refund.post." : "pay.post.") + payment.payment_type)}</p><p>{t("doc.post.final")}</p></>}
          confirmLabel={t("sales.post")}
          errorOf={(e) => errorText(t, e)}
          onConfirm={async () => {
            await api.post(path + "post/");
            toast(t("pay.posted", { no }));
            await reload();
          }}
          onClose={close}
        >
          <dl className="facts facts--dialog">
            <div><dt>{t("doc." + side)}</dt><dd><bdi>{payment.partner_name}</bdi></dd></div>
            <div><dt>{t("pay.amount")}</dt><dd>{money(payment.amount)}</dd></div>
            <div><dt>{t(payment.payment_type === "inbound" ? "pay.account.in" : "pay.account.out")}</dt><dd><bdi>{payment.account_name}</bdi></dd></div>
          </dl>
        </ConfirmDialog>
      )}
      {open === "cancel" && (
        <ConfirmDialog
          title={t("pay.cancel.title", { no })}
          body={<><p>{t("pay.cancel.body")}</p>{toCents(payment.allocated_amount) > 0n && <p>{t("pay.cancel.invoices")}</p>}<p>{t("doc.cancel.final")}</p></>}
          confirmLabel={t("pay.cancel")}
          danger
          reasonLabel={t("doc.cancel.reason")}
          errorOf={(e) => errorText(t, e)}
          onConfirm={async (reason) => {
            await api.post(path + "cancel/", { cancellation_reason: reason });
            toast(t("pay.cancelled", { no }));
            await reload();
          }}
          onClose={close}
        />
      )}
      {open === "delete" && <DeleteDialog path={path} name={no} body={t("doc.delete.body")} onDone={() => navigate("/payments", { replace: true })} onClose={close} />}
    </>
  );
}
