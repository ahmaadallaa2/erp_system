import { useCallback, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { NumberInput } from "../../components/ui/form";
import { useToast } from "../../components/ui/Toast";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { decimalText, inputText, isDecimal, toCents } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { apiPage } from "../../lib/paged";
import { errorText } from "../../lib/serverText";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { Pager, pageRange } from "../invoices/components/Pager";
import { isoDateText } from "../invoices/lib/data";
import { SIDE, loadInvoice } from "../invoices/lib/invoice";
import { SETTLES, type Payment } from "./payment";

interface Allocation {
  id: string;
  invoice_id: string;
  invoice_number: string;
  amount: string;
  invoice_amount_due: string;
}

interface OpenInvoice {
  id: string;
  number: string;
  date: string;
  branch: string;
  total: string;
  due: string;
}

interface Data {
  done: Allocation[];
  open: OpenInvoice[];
  openTotal: number;
}

type ApiOpen = { id: string; invoice_number: string; date?: string; invoice_date?: string; branch_name: string; total_amount: string; amount_due: string };

/** The invoices a posted payment settles, and the unpaid ones it can still settle, oldest first. */
export function Allocations({ session, payment, onChanged }: { session: Session; payment: Payment; onChanged: () => Promise<void> }) {
  const { t, lang } = useI18n();
  const cur = currencyLabel(t);
  const { kind, side, invoiceType } = SETTLES[payment.payment_type];
  const { nav, dateField } = SIDE[kind];
  const canAllocate = can(session.user, "accounting.payment.allocate") && can(session.user, kind + ".invoice.view");
  const left = toCents(payment.unallocated_amount);
  const [page, setPage] = useState(1);
  /** The invoice this payment was opened from comes first. */
  const first = useSearchParams()[0].get("invoice");

  const load = useCallback(async (): Promise<Data> => {
    const [done, list, wanted] = await Promise.all([
      api.get<Allocation[]>(`/accounting/payments/${payment.id}/allocations/`),
      canAllocate && left > 0n ? apiPage<ApiOpen>(`/${kind}/invoices/`, "", { [side]: payment.partner, unpaid: "true", ordering: "date" }, page) : null,
      canAllocate && left > 0n && first ? loadInvoice(kind, first).catch(() => null) : null,
    ]);
    const open = (list?.results ?? []).map((i) => ({ id: i.id, number: i.invoice_number, date: i[dateField] ?? "", branch: i.branch_name, total: i.total_amount, due: i.amount_due }));
    if (page === 1 && wanted?.status === "posted" && toCents(wanted.due) > 0n && wanted.party.id === payment.partner) {
      const row = { id: wanted.id, number: wanted.number, date: wanted.date, branch: wanted.branch.name, total: wanted.total, due: wanted.due };
      open.splice(0, open.length, row, ...open.filter((i) => i.id !== row.id));
    }
    return { done, open, openTotal: list?.count ?? 0 };
  }, [payment.id, payment.partner, canAllocate, left, kind, side, dateField, page, first]);
  const { data, status, reload } = useRemote<Data>(load, { done: [], open: [], openTotal: 0 }, true);
  const range = pageRange(data.openTotal, page);

  return (
    <div className="panel">
      <h2 className="panel__title">{t("alloc.title")}</h2>
      <dl className="facts">
        <div><dt>{t("pay.amount")}</dt><dd><span className="num">{decimalText(payment.amount)}</span> {cur}</dd></div>
        <div><dt>{t("alloc.used")}</dt><dd><span className="num">{decimalText(payment.allocated_amount)}</span> {cur}</dd></div>
        <div><dt>{t("pay.left")}</dt><dd><span className="num">{decimalText(payment.unallocated_amount)}</span> {cur}</dd></div>
      </dl>

      {status === "loading" && <span className="skel panel__skel" style={{ inlineSize: 260 }} aria-hidden="true" />}
      {status === "error" && <p className="note">{t("ui.err.title")} <button type="button" className="link-btn" onClick={reload}>{t("sales.err.retry")}</button></p>}

      {status === "ready" && data.done.length > 0 && (
        <div className="lines lines--read">
          <table aria-label={t("alloc.done")}>
            <thead>
              <tr>
                <th scope="col">{t("sales.c.no")}</th>
                <th scope="col" className="num-col">{t("alloc.used")} ({cur})</th>
                <th scope="col" className="num-col">{t("alloc.stillDue")} ({cur})</th>
              </tr>
            </thead>
            <tbody>
              {data.done.map((a) => (
                <tr key={a.id}>
                  <th scope="row"><Link className="ref-link" to={`${nav}/${a.invoice_id}`}><span className="num">{a.invoice_number}</span></Link></th>
                  <td data-label={t("alloc.used")} className="num-col"><span className="num">{decimalText(a.amount)}</span></td>
                  <td data-label={t("alloc.stillDue")} className="num-col"><span className="num">{decimalText(a.invoice_amount_due)}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {status === "ready" && left === 0n && <p className="note note--in">{t("alloc.full")}</p>}
      {status === "ready" && canAllocate && left > 0n && (
        <>
          <h3 className="panel__title">{t("alloc.open", { name: payment.partner_name })}</h3>
          {data.open.length === 0 ? (
            <p className="empty">{t("alloc.none")}</p>
          ) : (
            <>
              <div className="lines lines--read">
                <table aria-label={t("alloc.open", { name: payment.partner_name })}>
                  <thead>
                    <tr>
                      <th scope="col">{t("sales.c.no")}</th>
                      <th scope="col">{t("sales.c.date")}</th>
                      <th scope="col">{t("ui.branch")}</th>
                      <th scope="col" className="num-col">{t("doc.due")} ({cur})</th>
                      <th scope="col" className="lines__allocate">{t("alloc.amount")} ({cur})</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.open.map((i) => (
                      // A new balance starts the row again with a new suggestion.
                      <OpenRow key={`${i.id}:${i.due}:${left}`} invoice={i} href={`${nav}/${i.id}`} date={isoDateText(i.date, lang)} paymentId={payment.id} invoiceType={invoiceType} left={left} onDone={async () => { await onChanged(); await reload(); }} />
                    ))}
                  </tbody>
                </table>
              </div>
              <Pager info={t("sales.showing", { from: range.from, to: range.to, total: data.openTotal })} current={range.current} pages={range.pages} onGo={setPage} />
            </>
          )}
        </>
      )}
    </div>
  );
}

function OpenRow({ invoice, href, date, paymentId, invoiceType, left, onDone }: { invoice: OpenInvoice; href: string; date: string; paymentId: string; invoiceType: string; left: bigint; onDone: () => Promise<void> }) {
  const { t } = useI18n();
  const toast = useToast();
  const due = toCents(invoice.due);
  const [amount, setAmount] = useState(() => inputText(decimalText(left < due ? left : due).replace(/,/g, "")));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const allocate = async () => {
    if (busy) return;
    if (!isDecimal(amount) || toCents(amount) === 0n) return setError(t("srv.amount"));
    setBusy(true);
    setError(null);
    try {
      await api.post(`/accounting/payments/${paymentId}/allocate/`, { invoice_id: invoice.id, invoice_type: invoiceType, amount });
      toast(t("alloc.ok", { no: invoice.number }));
      await onDone();
    } catch (e) {
      setError(errorText(t, e));
    }
    setBusy(false);
  };

  return (
    <tr>
      <th scope="row"><Link className="ref-link" to={href}><span className="num">{invoice.number}</span></Link></th>
      <td data-label={t("sales.c.date")}>{date}</td>
      <td data-label={t("ui.branch")}><bdi>{invoice.branch}</bdi></td>
      <td data-label={t("doc.due")} className="num-col"><span className="num">{decimalText(invoice.due)}</span></td>
      <td className="lines__allocate">
        <span className="allocate">
          <NumberInput value={amount} aria-label={t("alloc.amountFor", { no: invoice.number })} aria-invalid={error ? true : undefined} onChange={(x) => { setAmount(x); setError(null); }} onKeyDown={(e) => { if (e.key === "Enter") void allocate(); }} />
          <button type="button" className="btn btn--outline" aria-label={t("alloc.do", { no: invoice.number })} aria-disabled={busy || undefined} onClick={() => void allocate()}>{t(busy ? "ui.working" : "alloc.button")}</button>
        </span>
        {error && <p className="fld__error" role="alert">{error}</p>}
      </td>
    </tr>
  );
}
