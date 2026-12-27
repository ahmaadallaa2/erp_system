import { useCallback } from "react";
import { createPortal } from "react-dom";
import { usePrint } from "../../components/documents/usePrint";
import { decimalText, quantityText } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { loadPrintData, type PrintData } from "../invoices/components/PrintInvoice";
import { isoDateText } from "../invoices/lib/data";
import { SIDE } from "../invoices/lib/invoice";
import { loadQr } from "../zatca/zatca";
import type { InvoiceReturn } from "./return";
import { SheetLogo } from "../../components/ui/pictures";

/** The credit note, or the return to a supplier, on A4. */
export function PrintReturn({ session, doc, onDone }: { session: Session; doc: InvoiceReturn; onDone: () => void }) {
  const load = useCallback(async () => {
    const [data, code] = await Promise.all([loadPrintData(session, { branch: { id: doc.branch }, party: { id: doc.partner } }), doc.kind === "sales" && doc.status === "posted" ? loadQr("return", doc.id) : null]);
    return { ...data, code: code?.image ?? "" };
  }, [session, doc]);
  const { data } = useRemote<PrintData | null>(load, null);
  return data && <Sheet doc={doc} data={data} onDone={onDone} />;
}

function Sheet({ doc, data, onDone }: { doc: InvoiceReturn; data: PrintData; onDone: () => void }) {
  const { t, lang } = useI18n();
  const cur = currencyLabel(t);
  const { company, details, branch, party } = data;
  const taxed = doc.lines.some((l) => l.tax_category);
  usePrint(doc.number, onDone);
  const line = (label: string, value: string | null | undefined, ltr = false) => value && <p>{label}: <bdi className={ltr ? "num" : undefined}>{value}</bdi></p>;
  const money = (value: string) => <><span className="num">{decimalText(value)}</span> {cur}</>;
  return createPortal(
    <article className="print-sheet" data-testid="print-sheet">
      <header className="sheet-head">
        <div><SheetLogo />
          <h1><bdi>{company}</bdi></h1>
          {line(t("ui.branch"), doc.branch_name)}
          {line(t("ui.address"), branch?.address || details?.address)}
          {line(t("partners.tax"), details?.tax_number, true)}
        </div>
        <div className="sheet-head__no">
          <h2>{t(`ret.print.${doc.kind}`)}</h2>
          <p className="sheet-no"><span className="num">{doc.number}</span></p>
          <p>{isoDateText(doc.date, lang)}</p>
          {doc.status === "draft" && <p className="sheet-flag">{t("print.draft")}</p>}
        </div>
      </header>
      <section className="sheet-party">
        <h3>{t(`doc.${SIDE[doc.kind].side}`)}</h3>
        <p className="sheet-party__name"><bdi>{doc.partner_name}</bdi></p>
        {line(t("partners.tax"), party?.tax_number, true)}
        {line(t("ret.invoice"), doc.invoice_number, true)}
        {line(t("ret.reason"), doc.reason)}
      </section>
      <table>
        <thead>
          <tr>
            <th scope="col" className="sheet-n">{t("print.n")}</th>
            <th scope="col">{t("sales.dlg.c.product")}</th>
            <th scope="col" className="sheet-num">{t("sales.dlg.c.qty")}</th>
            {taxed && <th scope="col" className="sheet-num">{t("vat.rate")}</th>}
            <th scope="col" className="sheet-num">{t("sales.dlg.c.total")}</th>
          </tr>
        </thead>
        <tbody>
          {doc.lines.map((l, n) => (
            <tr key={l.item}>
              <td className="sheet-n num">{n + 1}</td>
              <td><bdi>{l.product_name}</bdi> <span className="sheet-code num">{l.product_sku}</span></td>
              <td className="sheet-num"><span className="num">{quantityText(l.quantity)}</span> <bdi>{l.unit_name}</bdi></td>
              {taxed && <td className="sheet-num">{l.tax_category === "S" ? <span className="num">{quantityText(l.tax_rate)}%</span> : t("vat.c." + l.tax_category)}</td>}
              <td className="sheet-num"><span className="num">{decimalText(l.net_amount)}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="sheet-foot">
        <div>{data.code && <img className="sheet-qr" src={data.code} alt="" />}</div>
        <dl>
          {taxed && <div><dt>{t("vat.net")}</dt><dd>{money(doc.net_amount)}</dd></div>}
          {taxed && <div><dt>{t("vat.tax")}</dt><dd>{money(doc.tax_amount)}</dd></div>}
          <div className="sheet-total"><dt>{t(taxed ? "vat.total" : "sales.c.total")}</dt><dd>{money(doc.total_amount)}</dd></div>
        </dl>
      </div>
      <div className="sheet-signs"><p>{t("print.issuedBy")}</p><p>{t("print.receivedBy")}</p></div>
    </article>,
    document.body
  );
}
