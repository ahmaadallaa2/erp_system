import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { inTypedOrder } from "../../../components/documents/lines";
import { can } from "../../../lib/access";
import { api } from "../../../lib/api";
import { loadContext } from "../../../lib/context";
import { decimalText, quantityText, toCents } from "../../../lib/decimal";
import { currencyLabel } from "../../../lib/format";
import { useI18n } from "../../../lib/i18n";
import { refList, type Branch } from "../../../lib/refData";
import type { Session } from "../../../lib/session";
import type { Partner } from "../../partners/partner";
import { loadCompany } from "../../settings/CompanyPanel";
import { isoDateText } from "../lib/data";
import { SIDE, type InvoiceDetail } from "../lib/invoice";
import type { InvoiceKind } from "../lib/kind";
import "./print.css";

export interface PrintData {
  company: string;
  /** Tax number, commercial record and contact: only some roles read them. */
  details: Awaited<ReturnType<typeof loadCompany>> | null;
  branch: Branch | null;
  party: Partner | null;
}

/** What the sheet shows besides the invoice. A part the user may not read is left out. */
export async function loadPrintData(session: Session, invoice: InvoiceDetail): Promise<PrintData> {
  const [context, details, branches, party] = await Promise.all([
    loadContext(),
    can(session.user, "core.company.view") ? loadCompany().catch(() => null) : null,
    refList("branches").catch(() => [] as Branch[]),
    can(session.user, "partners.partner.view") ? api.get<Partner>(`/partners/partners/${invoice.party.id}/`).catch(() => null) : null,
  ]);
  return { company: context.company?.name ?? "", details, branch: branches.find((b) => b.id === invoice.branch.id) ?? null, party };
}

/**
 * The invoice on A4, in the page language. It is on the page only while printing (print.css hides the rest), and calls
 * the browser's print dialog as soon as it is there.
 */
export function PrintInvoice({ kind, invoice, data, onDone }: { kind: InvoiceKind; invoice: InvoiceDetail; data: PrintData; onDone: () => void }) {
  const { t, lang } = useI18n();
  const cur = currencyLabel(t);
  const { company, details, branch, party } = data;

  const asked = useRef(false); // once, also when React runs the effect twice in development

  useEffect(() => {
    const title = document.title;
    document.title = invoice.number; // the suggested file name when it is saved as PDF
    window.addEventListener("afterprint", onDone);
    if (!asked.current) {
      asked.current = true;
      void document.fonts.ready.then(() => window.print());
    }
    return () => {
      document.title = title;
      window.removeEventListener("afterprint", onDone);
    };
  }, [invoice.number, onDone]);

  const line = (label: string, value: string | null | undefined, ltr = false) => value && <p>{label}: <bdi className={ltr ? "num" : undefined}>{value}</bdi></p>;
  const money = (amount: string) => <><span className="num">{decimalText(amount)}</span> {cur}</>;

  return createPortal(
    <article className="print-sheet" data-testid="print-sheet">
      <header className="sheet-head">
        <div>
          <h1><bdi>{company}</bdi></h1>
          {line(t("ui.branch"), invoice.branch.name)}
          {line(t("ui.address"), branch?.address || details?.address)}
          {line(t("ui.phone"), branch?.phone || details?.phone, true)}
          {line(t("partners.tax"), details?.tax_number, true)}
          {line(t("partners.cr"), details?.commercial_record, true)}
        </div>
        <div className="sheet-head__no">
          <h2>{t(`print.${kind}`)}</h2>
          <p className="sheet-no"><span className="num">{invoice.number}</span></p>
          <p>{isoDateText(invoice.date, lang)}</p>
          {invoice.status !== "posted" && <p className="sheet-flag">{t(invoice.status === "draft" ? "print.draft" : "status.cancelled")}</p>}
        </div>
      </header>

      <section className="sheet-party">
        <h3>{t(`doc.${SIDE[kind].side}`)}</h3>
        <p className="sheet-party__name"><bdi>{invoice.party.name}</bdi></p>
        {line(t("ui.address"), [party?.address, party?.city].filter(Boolean).join(t("ui.comma")))}
        {line(t("ui.phone"), party?.phone, true)}
        {line(t("partners.tax"), party?.tax_number, true)}
        {line(t("doc.supplierNumber"), invoice.supplierNumber, true)}
      </section>

      <table>
        <thead>
          <tr>
            <th scope="col" className="sheet-n">{t("print.n")}</th>
            <th scope="col">{t("sales.dlg.c.product")}</th>
            <th scope="col" className="sheet-num">{t("sales.dlg.c.qty")}</th>
            <th scope="col" className="sheet-num">{t("sales.dlg.c.price")}</th>
            <th scope="col" className="sheet-num">{t("sales.dlg.c.total")}</th>
          </tr>
        </thead>
        <tbody>
          {inTypedOrder(invoice.items).map((i, n) => (
            <tr key={i.id}>
              <td className="sheet-n num">{n + 1}</td>
              <td><bdi>{i.product_name}</bdi> <span className="sheet-code num">{i.product_sku}</span></td>
              <td className="sheet-num"><span className="num">{quantityText(i.quantity)}</span> <bdi>{i.unit_name}</bdi></td>
              <td className="sheet-num"><span className="num">{decimalText(i.unit_price)}</span></td>
              <td className="sheet-num"><span className="num">{decimalText(i.line_total)}</span></td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="sheet-foot">
        <div>{invoice.notes && <><h3>{t("ui.notes")}</h3><p className="doc-notes" dir="auto">{invoice.notes}</p></>}</div>
        <dl>
          {toCents(invoice.shipping) > 0n && <div><dt>{t("doc.shipping")}</dt><dd>{money(invoice.shipping)}</dd></div>}
          {toCents(invoice.clearance) > 0n && <div><dt>{t("doc.clearance")}</dt><dd>{money(invoice.clearance)}</dd></div>}
          <div className="sheet-total"><dt>{t("sales.c.total")}</dt><dd>{money(invoice.total)}</dd></div>
          {invoice.status === "posted" && <div><dt>{t("doc.paid")}</dt><dd>{money(invoice.paid)}</dd></div>}
          {invoice.status === "posted" && <div><dt>{t("doc.due")}</dt><dd>{money(invoice.due)}</dd></div>}
        </dl>
      </div>
      <div className="sheet-signs"><p>{t("print.issuedBy")}</p><p>{t("print.receivedBy")}</p></div>
    </article>,
    document.body
  );
}
