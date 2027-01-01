import { asWritten } from "../../components/documents/lines";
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
import { decimalText, quantityText, toCents } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { errorText } from "../../lib/serverText";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { InvoiceTotals } from "../invoices/components/InvoiceTotals";
import { loadPrintData, PrintInvoice, type PrintData } from "../invoices/components/PrintInvoice";
import { isoDateText } from "../invoices/lib/data";
import { SIDE } from "../invoices/lib/invoice";
import { MakeInvoiceDialog } from "./MakeInvoiceDialog";
import { asInvoice, ORDERS_PATH, ordersHref, type Order } from "./order";
import { OrderBadge } from "./OrderBadge";
import { DocumentFoot } from "../../components/documents/DocumentFoot";

export function OrderPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const { id = "" } = useParams();
  const { status, data, forbidden, missing, reload } = useRemote<Order | null>(useCallback(() => api.get<Order>(`${ORDERS_PATH}${id}/`), [id]), null, true);
  return (
    <PageShell session={session} active="orders" title={data ? t("ord.title." + data.kind, { no: data.number }) : t("nav.orders.sales")} back={data ? { to: ordersHref(data.kind), label: t("nav.orders." + data.kind) } : undefined}>
      {status === "error" ? <ErrorState forbidden={forbidden} missing={missing} retry={reload} /> : data ? <OrderView session={session} order={data} reload={reload} /> : <LoadingCard />}
    </PageShell>
  );
}

type Step = "open" | "draft" | "close" | "delete" | "invoice";

function OrderView({ session, order, reload }: { session: Session; order: Order; reload: () => Promise<void> }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const { kind, status, number: no } = order;
  const { nav, side } = SIDE[kind];
  const cur = currencyLabel(t);
  const may = (action: string) => can(session.user, `${kind}.${action}`);
  const [step, setStep] = useState<Step | null>(() => (status === "draft" && may("order.approve") && (location.state as { open?: boolean } | null)?.open ? "open" : null));
  const [sheet, setSheet] = useState<PrintData | null>(null);
  const path = `${ORDERS_PATH}${order.id}/`;
  const invoiced = order.invoices.some((i) => i.status !== "cancelled");
  const invoice = asInvoice(order);
  const close = () => {
    setStep(null);
    if (location.state) navigate(location.pathname, { replace: true, state: null });
  };
  const run = (action: "open" | "draft" | "close") => async (reason?: string) => {
    await api.post(`${path}${action}/`, action === "close" ? { reason: reason ?? "" } : {});
    toast(t(`ord.done.${kind}.${action}`, { no }));
    await reload();
  };
  const print = async () => {
    try {
      setSheet(await loadPrintData(session, invoice));
    } catch (e) {
      toast(errorText(t, e));
    }
  };
  const button = (name: Step, label: string, look = "btn--outline") => <button type="button" className={"btn " + look} onClick={() => setStep(name)}>{label}</button>;

  return (
    <>
      <div className="doc-head">
        <div className="doc-head__badges"><OrderBadge order={order} /></div>
        <div className="doc-head__actions">
          {status === "draft" && may("order.approve") && button("open", t("ord.open." + kind), "btn--primary")}
          {status === "open" && order.progress !== "all" && may("invoice.create") && button("invoice", t("ord.make." + kind), "btn--primary")}
          <button type="button" className="btn btn--outline" onClick={() => void print()}>{t("print.button")}</button>
          {status === "draft" && may("order.create") && <Link className="btn btn--outline" to={`/orders/${order.id}/edit`}>{t("ui.edit")}</Link>}
          {status !== "draft" && !invoiced && may("order.approve") && button("draft", t("ord.toDraft"))}
          {status === "open" && order.progress !== "all" && may("order.approve") && button("close", t("ord.close." + kind), "btn--outline btn--outline-danger")}
          {status === "draft" && may("order.create") && button("delete", t("ui.delete"), "btn--outline btn--outline-danger")}
        </div>
      </div>
      {status === "draft" && !may("order.approve") && <p className="note note--in">{t("ord.waits")}</p>}
      {order.is_past && <p className="note note--in">{t("ord.past." + kind)}</p>}
      <div className="panel">
        <dl className="detail">
          <div><dt>{t(`doc.${side}`)}</dt><dd><bdi>{order.partner_name}</bdi></dd></div>
          <div><dt>{t("sales.c.date")}</dt><dd>{isoDateText(order.date, lang)}</dd></div>
          {order.sales_rep_name && <div><dt>{t("rep.one")}</dt><dd><bdi>{order.sales_rep_name}</bdi></dd></div>}
          {order.until && <div><dt>{t("ord.until." + kind)}</dt><dd>{isoDateText(order.until, lang)}</dd></div>}
          <div><dt>{t("ui.branch")}</dt><dd><bdi>{order.branch_name}</bdi></dd></div>
          {order.warehouse_name && <div><dt>{t(kind === "sales" ? "doc.warehouse.out" : "doc.warehouse.in")}</dt><dd><bdi>{order.warehouse_name}</bdi></dd></div>}
          {order.created_by_name && <div><dt>{t("ord.by")}</dt><dd><bdi>{order.created_by_name}</bdi></dd></div>}
          {order.opened_at && <div><dt>{t("ord.openedOn." + kind)}</dt><dd>{momentText(order.opened_at, lang)}{order.opened_by_name && <> (<bdi>{order.opened_by_name}</bdi>)</>}</dd></div>}
          {order.closed_at && <div><dt>{t("ord.closedOn")}</dt><dd>{momentText(order.closed_at, lang)}</dd></div>}
        </dl>
        {order.closing_reason && <><h2 className="fld__label detail__notes">{t("ord.closedWhy")}</h2><p className="doc-notes" dir="auto">{order.closing_reason}</p></>}
        {order.notes && <><h2 className="fld__label detail__notes">{t("ord.notes." + kind)}</h2><p className="doc-notes" dir="auto">{order.notes}</p></>}
      </div>

      <div className="panel">
        <h2 className="panel__title">{t("doc.lines")}</h2>
        <OrderLines order={order} />
        <div className="doc-foot"><div /><InvoiceTotals invoice={invoice} /></div>
      </div>

      {order.invoices.length > 0 && (
        <div className="panel">
          <h2 className="panel__title">{t("ord.invoices")}</h2>
          <div className="lines lines--read">
            <table aria-label={t("ord.invoices")}>
              <thead>
                <tr>
                  <th scope="col">{t("ret.invoice")}</th>
                  <th scope="col">{t("sales.c.date")}</th>
                  <th scope="col">{t("sales.c.status")}</th>
                  <th scope="col" className="num-col lines__total">{t("sales.c.total")} ({cur})</th>
                </tr>
              </thead>
              <tbody>
                {order.invoices.map((i) => (
                  <tr key={i.id}>
                    <th scope="row"><Link className="ref-link" to={`${nav}/${i.id}`}><span className="num">{i.number}</span></Link></th>
                    <td data-label={t("sales.c.date")}>{isoDateText(i.date, lang)}</td>
                    <td data-label={t("sales.c.status")}><StatusBadge status={i.status} /></td>
                    <td data-label={t("sales.c.total")} className="num-col"><span className="num">{decimalText(i.total_amount)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <DocumentFoot on="order" id={order.id} canAdd={may("order.create")} />
      {(step === "open" || step === "draft" || step === "close") && (
        <ConfirmDialog
          title={t(step === "draft" ? "ord.toDraft.title" : `ord.${step}.title.${kind}`, { no })}
          body={<p>{t(step === "draft" ? "ord.toDraft.body" : `ord.${step}.body.${kind}`)}</p>}
          confirmLabel={t(step === "draft" ? "ord.toDraft" : `ord.${step}.${kind}`)}
          danger={step === "close"}
          reasonLabel={step === "close" ? t("ord.close.reason") : undefined}
          errorOf={(e) => errorText(t, e)}
          onConfirm={run(step)}
          onClose={close}
        />
      )}
      {step === "delete" && <DeleteDialog path={path} name={no} body={t("doc.delete.body")} onDone={() => navigate(ordersHref(kind), { replace: true })} onClose={close} />}
      {step === "invoice" && <MakeInvoiceDialog session={session} order={order} onClose={close} />}
      {sheet && <PrintInvoice kind={kind} invoice={invoice} data={sheet} order={{ title: t("ord.print." + kind), draft: status === "draft", until: order.until ? { label: t("ord.until." + kind), text: isoDateText(order.until, lang) } : null }} onDone={() => setSheet(null)} />}
    </>
  );
}

/** The lines with their prices, and how much of each is on an invoice once there is one. */
function OrderLines({ order }: { order: Order }) {
  const { t } = useI18n();
  const cur = currencyLabel(t);
  const { kind } = order;
  const progress = order.progress !== "none";
  const offs = order.lines.some((l) => Number(l.discount_percent) > 0);
  const quantity = (value: string, unit?: string) => <span><span className="num">{quantityText(value)}</span>{unit && <> <bdi className="lines__unit">{unit}</bdi></>}</span>;
  return (
    <div className="lines lines--read">
      <table aria-label={t("doc.lines")}>
        <thead>
          <tr>
            <th scope="col">{t("sales.dlg.c.product")}</th>
            <th scope="col" className="num-col lines__qty">{t("sales.dlg.c.qty")}</th>
            {progress && <th scope="col" className="num-col lines__qty">{t("ord.invoiced." + kind)}</th>}
            {progress && <th scope="col" className="num-col lines__qty">{t("ord.left")}</th>}
            <th scope="col" className="num-col lines__price">{t("sales.dlg.c.price")} ({cur})</th>
            {offs && <th scope="col" className="num-col lines__off">{t("vat.off")}</th>}
            <th scope="col" className="num-col lines__total">{t("sales.dlg.c.total")} ({cur})</th>
          </tr>
        </thead>
        <tbody>
          {order.lines.map((l) => (
            <tr key={l.id}>
              <th scope="row"><bdi className="lines__name">{l.product_name}</bdi> <span className="lines__code num">{l.product_sku}</span></th>
              <td data-label={t("sales.dlg.c.qty")} className="num-col">{quantity(asWritten(l).quantity, asWritten(l).unit)}</td>
              {progress && <td data-label={t("ord.invoiced." + kind)} className="num-col">{quantity(l.invoiced, l.unit ? l.unit_name : undefined)}</td>}
              {progress && <td data-label={t("ord.left")} className="num-col">{quantity(l.left, l.unit ? l.unit_name : undefined)}</td>}
              <td data-label={t("sales.dlg.c.price")} className="num-col"><span className="num">{decimalText(asWritten(l).price)}</span></td>
              {offs && <td data-label={t("vat.off")} className="num-col"><span className="num">{Number(l.discount_percent) ? quantityText(l.discount_percent) + "%" : "—"}</span></td>}
              <td data-label={t("sales.dlg.c.total")} className="num-col"><span className="num">{decimalText(toCents(l.line_total) + toCents(l.discount_share))}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
