import { useCallback, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { LinesTable } from "../../components/documents/LinesTable";
import { asWritten, inTypedOrder } from "../../components/documents/lines";
import { PaymentBadge, StatusBadge } from "../../components/documents/status";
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
import { InvoiceReturns } from "../returns/InvoiceReturns";
import { EInvoiceNote } from "../zatca/EInvoiceNote";
import { loadQr } from "../zatca/zatca";
import { isoDateText } from "./lib/data";
import { SIDE, invoicePath, loadInvoice, type InvoiceDetail } from "./lib/invoice";
import type { InvoiceKind } from "./lib/kind";
import { InvoicePayments } from "./components/InvoicePayments";
import { InvoiceTotals } from "./components/InvoiceTotals";
import { PrintInvoice, loadPrintData, type PrintData } from "./components/PrintInvoice";
import { DocumentFoot } from "../../components/documents/DocumentFoot";

/** One invoice: what it says, how much is paid, and the next steps the user may take. */
export function InvoicePage({ session, kind }: { session: Session; kind: InvoiceKind }) {
  const { t } = useI18n();
  const { id = "" } = useParams();
  const load = useCallback(() => loadInvoice(kind, id), [kind, id]);
  const { status, data: invoice, forbidden, missing, reload } = useRemote<InvoiceDetail | null>(load, null, true);

  return (
    <PageShell session={session} active={kind} title={invoice ? t(`doc.title.${kind}`, { no: invoice.number }) : t(`${kind}page.title`)} back={{ to: SIDE[kind].nav, label: t(`${kind}page.title`) }}>
      {status === "error" ? <ErrorState forbidden={forbidden} missing={missing} retry={reload} /> : invoice ? <Invoice session={session} kind={kind} invoice={invoice} reload={reload} /> : <LoadingCard />}
    </PageShell>
  );
}

function Invoice({ session, kind, invoice, reload }: { session: Session; kind: InvoiceKind; invoice: InvoiceDetail; reload: () => Promise<void> }) {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const location = useLocation();
  const { side, nav } = SIDE[kind];
  const cur = currencyLabel(t);
  const may = (action: string) => can(session.user, `${kind}.invoice.${action}`);
  const draft = invoice.status === "draft";
  const posted = invoice.status === "posted";
  const canPost = draft && may("post");
  // "Save and post" in the form comes here with the question already open.
  const [open, setOpen] = useState<"post" | "cancel" | "delete" | null>(() => (canPost && (location.state as { post?: boolean } | null)?.post ? "post" : null));
  const path = invoicePath(kind, invoice.id);
  const [sheet, setSheet] = useState<PrintData | null>(null);
  const [preparing, setPreparing] = useState(false);
  const print = async () => {
    if (preparing) return;
    setPreparing(true);
    try {
      const [data, code] = await Promise.all([loadPrintData(session, invoice), kind === "sales" && posted ? loadQr("invoice", invoice.id) : null]);
      setSheet({ ...data, code: code?.image ?? "" });
    } catch (e) {
      toast(errorText(t, e));
    }
    setPreparing(false);
  };
  const printed = useCallback(() => setSheet(null), []);
  const due = toCents(invoice.due);

  const close = () => {
    setOpen(null);
    if (location.state) navigate(location.pathname, { replace: true, state: null });
  };
  const money = (amount: string) => <><span className="num">{decimalText(amount)}</span> {cur}</>;

  return (
    <>
      <div className="doc-head">
        <div className="doc-head__badges">
          <StatusBadge status={invoice.status} />
          {posted && <PaymentBadge state={invoice.payment} />}
          {invoice.overdue && <span className="status stock--out">{t("credit.overdue")}</span>}
        </div>
        <div className="doc-head__actions">
          {canPost && <button type="button" className="btn btn--primary" onClick={() => setOpen("post")}>{t("sales.post")}</button>}
          {posted && due > 0n && can(session.user, "accounting.payment.create") && (
            <Link className="btn btn--primary" to={`/payments/new?invoice=${invoice.id}&kind=${kind}`}>{t(`doc.pay.${kind}`)}</Link>
          )}
          <button type="button" className="btn btn--outline" aria-disabled={preparing || undefined} onClick={() => void print()}>{t(preparing ? "ui.working" : "print.button")}</button>
          {draft && may("edit") && <Link className="btn btn--outline" to={`${nav}/${invoice.id}/edit`}>{t("ui.edit")}</Link>}
          {draft && may("delete") && <button type="button" className="btn btn--outline btn--outline-danger" onClick={() => setOpen("delete")}>{t("ui.delete")}</button>}
          {posted && can(session.user, `${kind}.return.create`) && invoice.items.some((i) => toCents(i.quantity) > toCents(i.returned_quantity)) && <Link className="btn btn--outline" to={`/returns/new?kind=${kind}&invoice=${invoice.id}`}>{t("ret.make")}</Link>}
          {posted && toCents(invoice.returned) === 0n && may("cancel") && <button type="button" className="btn btn--outline btn--outline-danger" onClick={() => setOpen("cancel")}>{t("doc.cancel")}</button>}
        </div>
      </div>

      {draft && !may("post") && <p className="note">{t("doc.awaitsPost")}</p>}
      {invoice.status === "cancelled" && (
        <p className="note">
          {t("doc.cancelledOn", { when: invoice.cancelledAt ? momentText(invoice.cancelledAt, lang) : "" })}
          {invoice.cancelReason && <> {t("doc.reason")} <bdi>{invoice.cancelReason}</bdi></>}
        </p>
      )}

      <div className="panel">
        <dl className="detail">
          <div><dt>{t(`doc.${side}`)}</dt><dd><bdi>{invoice.party.name}</bdi></dd></div>
          <div><dt>{t("sales.c.date")}</dt><dd>{isoDateText(invoice.date, lang)}</dd></div>
          {invoice.center && <div><dt>{t("cc.one")}</dt><dd><bdi>{invoice.center.name}</bdi></dd></div>}
          {invoice.rep && <div><dt>{t("rep.one")}</dt><dd><bdi>{invoice.rep.name}</bdi></dd></div>}
          {invoice.dueDate && <div><dt>{t("credit.due")}</dt><dd>{isoDateText(invoice.dueDate, lang)}</dd></div>}
          <div><dt>{t("ui.branch")}</dt><dd><bdi>{invoice.branch.name}</bdi></dd></div>
          <div><dt>{t(kind === "purchases" ? "doc.warehouse.in" : "doc.warehouse.out")}</dt><dd>{invoice.warehouse ? <bdi>{invoice.warehouse.name}</bdi> : t("doc.warehouse.notSet")}</dd></div>
          {invoice.supplierNumber && <div><dt>{t("doc.supplierNumber")}</dt><dd><bdi>{invoice.supplierNumber}</bdi></dd></div>}
          {invoice.entry && can(session.user, "accounting.journal_entry.view") && <div><dt>{t("je.entry")}</dt><dd><Link className="ref-link" to={"/journal/" + invoice.entry}>{t("sales.toast.entry")}</Link></dd></div>}
          {invoice.postedAt && <div><dt>{t("doc.postedOn")}</dt><dd>{momentText(invoice.postedAt, lang)}</dd></div>}
        </dl>
      </div>

      <div className="panel">
        <h2 className="panel__title">{t("doc.lines")}</h2>
        <LinesTable rows={inTypedOrder(invoice.items).map((i) => ({ id: i.id, name: i.product_name, code: i.product_sku, ...asWritten(i), lots: i.lots, tracking: i.tracking, off: i.discount_percent, total: decimalText(toCents(i.line_total) + toCents(i.discount_share)).replace(/,/g, "") }))} priceLabel={t("sales.dlg.c.price")} />
        <div className="doc-foot">
          <div className="doc-foot__notes">
            {invoice.notes && <><h3 className="fld__label">{t("ui.notes")}</h3><p className="doc-notes" dir="auto">{invoice.notes}</p></>}
          </div>
          <InvoiceTotals invoice={invoice} />
        </div>
      </div>

      {posted && kind === "sales" && <EInvoiceNote session={session} kind="invoice" id={invoice.id} />}
      {posted && can(session.user, `${kind}.return.view`) && <InvoiceReturns kind={kind} invoice={invoice.id} />}
      {posted && can(session.user, "accounting.payment.view") && <InvoicePayments invoiceId={invoice.id} />}

      <DocumentFoot on={kind === "sales" ? "sales_invoice" : "purchase_invoice"} id={invoice.id} canAdd={can(session.user, `${kind}.invoice.create`)} />
      {sheet && <PrintInvoice kind={kind} invoice={invoice} data={sheet} onDone={printed} />}

      {open === "post" && (
        <ConfirmDialog
          title={t("sales.dlg.title", { no: invoice.number })}
          body={<><p>{t(`${kind}.dlg.body`)}</p><p>{t("doc.post.final")}</p></>}
          confirmLabel={t("sales.post")}
          errorOf={(e) => errorText(t, e)}
          onConfirm={async () => {
            await api.post(path + "post/");
            toast(t("sales.toast", { no: invoice.number }));
            await reload();
          }}
          onClose={close}
        >
          <dl className="facts facts--dialog">
            <div><dt>{t(`doc.${side}`)}</dt><dd><bdi>{invoice.party.name}</bdi></dd></div>
            <div><dt>{t("sales.c.total")}</dt><dd>{money(invoice.total)}</dd></div>
          </dl>
        </ConfirmDialog>
      )}
      {open === "cancel" && (
        <ConfirmDialog
          title={t("doc.cancel.title", { no: invoice.number })}
          body={<><p>{t(`doc.cancel.${kind}`)}</p>{toCents(invoice.paid) > 0n && <p>{t("doc.cancel.payments")}</p>}<p>{t("doc.cancel.final")}</p></>}
          confirmLabel={t("doc.cancel")}
          danger
          reasonLabel={t("doc.cancel.reason")}
          errorOf={(e) => errorText(t, e)}
          onConfirm={async (reason) => {
            await api.post(path + "cancel/", { cancellation_reason: reason });
            toast(t("doc.cancelled", { no: invoice.number }));
            await reload();
          }}
          onClose={close}
        />
      )}
      {open === "delete" && <DeleteDialog path={path} name={invoice.number} body={t("doc.delete.body")} onDone={() => navigate(nav, { replace: true })} onClose={close} />}
    </>
  );
}
