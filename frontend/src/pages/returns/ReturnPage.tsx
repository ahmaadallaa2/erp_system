import { useCallback, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { LinesTable } from "../../components/documents/LinesTable";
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
import { SIDE } from "../invoices/lib/invoice";
import { EInvoiceNote } from "../zatca/EInvoiceNote";
import { PrintReturn } from "./PrintReturn";
import { RETURNS_PATH, returnsHref, type InvoiceReturn } from "./return";
import { DocumentFoot } from "../../components/documents/DocumentFoot";

export function ReturnPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const { id = "" } = useParams();
  const { status, data, forbidden, missing, reload } = useRemote<InvoiceReturn | null>(useCallback(() => api.get<InvoiceReturn>(`${RETURNS_PATH}${id}/`), [id]), null, true);
  return (
    <PageShell session={session} active="returns" title={data ? t("ret.title." + data.kind, { no: data.number }) : t("nav.returns.sales")} back={data ? { to: returnsHref(data.kind), label: t("nav.returns." + data.kind) } : undefined}>
      {status === "error" ? <ErrorState forbidden={forbidden} missing={missing} retry={reload} /> : data ? <ReturnView session={session} doc={data} reload={reload} /> : <LoadingCard />}
    </PageShell>
  );
}

function ReturnView({ session, doc, reload }: { session: Session; doc: InvoiceReturn; reload: () => Promise<void> }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const cur = currencyLabel(t);
  const { kind, number: no } = doc;
  const { nav, side } = SIDE[kind];
  const may = (action: string) => can(session.user, `${kind}.return.${action}`);
  const draft = doc.status === "draft";
  const [open, setOpen] = useState<"post" | "delete" | null>(() => (draft && may("post") && (location.state as { post?: boolean } | null)?.post ? "post" : null));
  const [printing, setPrinting] = useState(false);
  const path = `${RETURNS_PATH}${doc.id}/`;
  const money = (value: string) => <><span className="num">{decimalText(value)}</span> {cur}</>;
  const taxed = doc.lines.some((l) => l.tax_category);
  const close = () => {
    setOpen(null);
    if (location.state) navigate(location.pathname, { replace: true, state: null });
  };
  return (
    <>
      <div className="doc-head">
        <div className="doc-head__badges"><StatusBadge voucher status={doc.status} /></div>
        <div className="doc-head__actions">
          {draft && may("post") && <button type="button" className="btn btn--primary" onClick={() => setOpen("post")}>{t("sales.post")}</button>}
          {!draft && toCents(doc.refundable) > 0n && can(session.user, "accounting.payment.create") && <Link className="btn btn--outline" to={`/payments/new?type=${kind === "sales" ? "outbound" : "inbound"}&refund=1&partner=${doc.partner}&amount=${doc.refundable}&branch=${doc.branch}${doc.sales_rep ? "&rep=" + doc.sales_rep : ""}`}>{t("pay.refund.make." + kind)}</Link>}
          <button type="button" className="btn btn--outline" onClick={() => setPrinting(true)}>{t("print.button")}</button>
          {draft && may("create") && <Link className="btn btn--outline" to={`/returns/${doc.id}/edit`}>{t("ui.edit")}</Link>}
          {draft && may("create") && <button type="button" className="btn btn--outline btn--outline-danger" onClick={() => setOpen("delete")}>{t("ui.delete")}</button>}
        </div>
      </div>
      {draft && !may("post") && <p className="note note--in">{t("doc.awaitsPost")}</p>}
      <div className="panel">
        <dl className="detail">
          <div><dt>{t(`doc.${side}`)}</dt><dd><bdi>{doc.partner_name}</bdi></dd></div>
          {doc.sales_rep_name && <div><dt>{t("rep.one")}</dt><dd><bdi>{doc.sales_rep_name}</bdi></dd></div>}
          <div><dt>{t("ret.invoice")}</dt><dd><Link className="ref-link" to={`${nav}/${doc.invoice}`}><span className="num">{doc.invoice_number}</span></Link></dd></div>
          <div><dt>{t("ret.date")}</dt><dd>{isoDateText(doc.date, lang)}</dd></div>
          <div><dt>{t("ui.branch")}</dt><dd><bdi>{doc.branch_name}</bdi></dd></div>
          <div><dt>{t("ret.goods")}</dt><dd>{doc.warehouse_name ? <bdi>{doc.warehouse_name}</bdi> : t("ret.goods.stay")}</dd></div>
          {doc.stock_transaction && can(session.user, "inventory.stock_transaction.view") && <div><dt>{t("inv.tab.moves")}</dt><dd><Link className="ref-link" to={"/inventory/transactions/" + doc.stock_transaction}>{t("cnt.open")}</Link></dd></div>}
          {doc.journal_entry && can(session.user, "accounting.journal_entry.view") && <div><dt>{t("je.entry")}</dt><dd><Link className="ref-link" to={"/journal/" + doc.journal_entry}>{t("sales.toast.entry")}</Link></dd></div>}
          {doc.posted_at && <div><dt>{t("doc.postedOn")}</dt><dd>{momentText(doc.posted_at, lang)}</dd></div>}
        </dl>
        <h2 className="fld__label detail__notes">{t("ret.reason")}</h2>
        <p className="doc-notes" dir="auto">{doc.reason}</p>
      </div>
      <div className="panel">
        <h2 className="panel__title">{t("doc.lines")}</h2>
        <LinesTable rows={doc.lines.map((l) => ({ id: l.item, name: l.product_name, code: l.product_sku, unit: l.unit_name, quantity: l.quantity, lots: l.lots, tracking: l.tracking, total: l.net_amount }))} />
        <div className="doc-foot">
          <div />
          <div className="totals">
            {taxed && <div className="totals__row"><span>{t("vat.net")}</span><span>{money(doc.net_amount)}</span></div>}
            {taxed && <div className="totals__row"><span>{t("vat.tax")}</span><span>{money(doc.tax_amount)}</span></div>}
            <div className="totals__row totals__row--sum"><span>{t(toCents(doc.tax_amount) ? "vat.total" : "sales.c.total")}</span><span>{money(doc.total_amount)}</span></div>
          </div>
        </div>
      </div>
      {!draft && kind === "sales" && <EInvoiceNote session={session} kind="return" id={doc.id} />}
      <DocumentFoot on="return" id={doc.id} canAdd={may("create")} />
      {open === "post" && (
        <ConfirmDialog
          title={t("ret.post.title", { no })}
          body={<><p>{t("ret.post.body." + kind)}</p><p>{t("ret.post.final")}</p></>}
          confirmLabel={t("sales.post")}
          errorOf={(e) => errorText(t, e)}
          onConfirm={async () => {
            await api.post(path + "post/");
            toast(t("ret.posted", { no }));
            await reload();
          }}
          onClose={close}
        >
          <dl className="facts facts--dialog">
            <div><dt>{t("ret.invoice")}</dt><dd className="num">{doc.invoice_number}</dd></div>
            <div><dt>{t("sales.c.total")}</dt><dd>{money(doc.total_amount)}</dd></div>
          </dl>
        </ConfirmDialog>
      )}
      {open === "delete" && <DeleteDialog path={path} name={no} body={t("doc.delete.body")} onDone={() => navigate(returnsHref(kind), { replace: true })} onClose={close} />}
      {printing && <PrintReturn session={session} doc={doc} onDone={() => setPrinting(false)} />}
    </>
  );
}
