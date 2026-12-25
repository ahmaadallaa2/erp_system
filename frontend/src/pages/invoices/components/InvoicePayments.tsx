import { useCallback } from "react";
import { Link } from "react-router";
import { api } from "../../../lib/api";
import { decimalText } from "../../../lib/decimal";
import { currencyLabel } from "../../../lib/format";
import { useI18n } from "../../../lib/i18n";
import { useRemote } from "../../../lib/useRemote";
import type { Payment } from "../../payments/payment";
import { isoDateText } from "../lib/data";

/** The receipts or payments that settle an invoice, for the roles that read them. */
export function InvoicePayments({ invoiceId }: { invoiceId: string }) {
  const { t, lang } = useI18n();
  const { data, status, reload } = useRemote<Payment[]>(useCallback(() => api.get<Payment[]>("/accounting/payments/?invoice=" + invoiceId), [invoiceId]), []);
  if (status === "ready" && data.length === 0) return null;
  return (
    <div className="panel">
      <h2 className="panel__title">{t("doc.payments")}</h2>
      {status === "loading" && <span className="skel" style={{ inlineSize: 240 }} aria-hidden="true" />}
      {status === "error" && <p className="note">{t("ui.err.title")} <button type="button" className="link-btn" onClick={reload}>{t("sales.err.retry")}</button></p>}
      <ul className="plain-list">
        {data.map((p) => (
          <li key={p.id}>
            <Link className="fu-draft" to={"/payments/" + p.id}>
              <span><span className="fu-draft__name num">{p.voucher_number}</span> <span className="fu-draft__meta">{isoDateText(p.date, lang)}</span></span>
              <span className="fu-draft__amount"><span className="num">{decimalText(p.amount)}</span> {currencyLabel(t)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
