import { useCallback } from "react";
import { Link } from "react-router";
import { StatusBadge } from "../../components/documents/status";
import { apiPage } from "../../lib/paged";
import { decimalText } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { useRemote } from "../../lib/useRemote";
import { isoDateText } from "../invoices/lib/data";
import type { InvoiceKind } from "../invoices/lib/kind";
import { RETURNS_PATH, type ReturnRow } from "./return";

/** The returns of an invoice, on the page of the invoice. Nothing is shown when there are none. */
export function InvoiceReturns({ kind, invoice }: { kind: InvoiceKind; invoice: string }) {
  const { t, lang } = useI18n();
  const { data } = useRemote<ReturnRow[]>(useCallback(async () => (await apiPage<ReturnRow>(RETURNS_PATH, "", { kind, invoice, ordering: "date" }, 1)).results, [kind, invoice]), []);
  if (data.length === 0) return null;
  const cur = currencyLabel(t);
  return (
    <div className="panel">
      <h2 className="panel__title">{t("nav.returns." + kind)}</h2>
      <div className="lines lines--read">
        <table aria-label={t("nav.returns." + kind)}>
          <thead>
            <tr>
              <th scope="col">{t("ret.no")}</th>
              <th scope="col">{t("sales.c.date")}</th>
              <th scope="col">{t("sales.c.status")}</th>
              <th scope="col" className="num-col lines__total">{t("sales.c.total")} ({cur})</th>
            </tr>
          </thead>
          <tbody>
            {data.map((r) => (
              <tr key={r.id}>
                <th scope="row"><Link className="ref-link" to={"/returns/" + r.id}><span className="num">{r.number}</span></Link></th>
                <td data-label={t("sales.c.date")}>{isoDateText(r.date, lang)}</td>
                <td data-label={t("sales.c.status")}><StatusBadge voucher status={r.status} /></td>
                <td data-label={t("sales.c.total")} className="num-col"><span className="num">{decimalText(r.total_amount)}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
