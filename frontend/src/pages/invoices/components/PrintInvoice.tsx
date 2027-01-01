import { createPortal } from "react-dom";
import { asWritten, inTypedOrder } from "../../../components/documents/lines";
import { lotsText } from "../../../components/documents/lots";
import { usePrint } from "../../../components/documents/usePrint";
import { can } from "../../../lib/access";
import { api } from "../../../lib/api";
import { loadContext } from "../../../lib/context";
import { decimalText, quantityText, toCents } from "../../../lib/decimal";
import { useI18n } from "../../../lib/i18n";
import { refList, type Branch } from "../../../lib/refData";
import type { Session } from "../../../lib/session";
import type { Partner } from "../../partners/partner";
import { loadCompany } from "../../settings/CompanyPanel";
import { isoDateText } from "../lib/data";
import { SIDE, type InvoiceDetail } from "../lib/invoice";
import type { InvoiceKind } from "../lib/kind";
import { useInvoiceTotals } from "./InvoiceTotals";
import { SheetLogo } from "../../../components/ui/pictures";
import "./print.css";

export interface PrintData {
  company: string;
  /** Tax number, commercial record and contact: only some roles read them. */
  details: Awaited<ReturnType<typeof loadCompany>> | null;
  branch: Branch | null;
  party: Partner | null;
  /** The QR code of the tax invoice, as a picture. */
  code?: string;
}

/** What the sheet shows besides the invoice. A part the user may not read is left out. */
export async function loadPrintData(session: Session, invoice: { branch: { id: string }; party: { id: string } }): Promise<PrintData> {
  const [context, details, branches, party] = await Promise.all([
    loadContext(),
    can(session.user, "core.company.view") ? loadCompany().catch(() => null) : null,
    refList("branches").catch(() => [] as Branch[]),
    can(session.user, "partners.partner.view") ? api.get<Partner>(`/partners/partners/${invoice.party.id}/`).catch(() => null) : null,
  ]);
  return { company: context.company?.name ?? "", details, branch: branches.find((b) => b.id === invoice.branch.id) ?? null, party };
}

/** A quotation or a purchase order prints as an invoice does, with its own title and its last day. */
export interface OrderSheet {
  title: string;
  draft: boolean;
  until: { label: string; text: string } | null;
}

/**
 * The invoice on A4, in the page language. It is on the page only while printing (print.css hides the rest), and calls
 * the browser's print dialog as soon as it is there.
 */
export function PrintInvoice({ kind, invoice, data, order, onDone }: { kind: InvoiceKind; invoice: InvoiceDetail; data: PrintData; order?: OrderSheet; onDone: () => void }) {
  const { t, lang } = useI18n();
  const { company, details, branch, party } = data;

  usePrint(invoice.number, onDone);

  const line = (label: string, value: string | null | undefined, ltr = false) => value && <p>{label}: <bdi className={ltr ? "num" : undefined}>{value}</bdi></p>;
  const totals = useInvoiceTotals(invoice);
  const taxed = invoice.items.some((i) => i.tax_category);
  const offs = invoice.items.some((i) => Number(i.discount_percent) > 0);

  return createPortal(
    <article className="print-sheet" data-testid="print-sheet">
      <header className="sheet-head">
        <div><SheetLogo />
          <h1><bdi>{company}</bdi></h1>
          {line(t("ui.branch"), invoice.branch.name)}
          {line(t("ui.address"), branch?.address || details?.address)}
          {line(t("ui.phone"), branch?.phone || details?.phone, true)}
          {line(t("partners.tax"), details?.tax_number, true)}
          {line(t("partners.cr"), details?.commercial_record, true)}
        </div>
        <div className="sheet-head__no">
          <h2>{order?.title ?? t(taxed && kind === "sales" ? (party?.tax_number || party?.commercial_record ? "vat.invoice" : "vat.invoice.simplified") : `print.${kind}`)}</h2>
          <p className="sheet-no"><span className="num">{invoice.number}</span></p>
          <p>{isoDateText(invoice.date, lang)}</p>
          {order?.until && <p>{order.until.label}: {order.until.text}</p>}
          {(order ? order.draft : invoice.status !== "posted") && <p className="sheet-flag">{t(invoice.status === "draft" ? "print.draft" : "status.cancelled")}</p>}
        </div>
      </header>

      <section className="sheet-party">
        <h3>{t(`doc.${SIDE[kind].side}`)}</h3>
        <p className="sheet-party__name"><bdi>{invoice.party.name}</bdi></p>
        {line(t("ui.address"), [party?.address, party?.building_number, party?.street, party?.district, party?.city, party?.postal_code].filter(Boolean).join(t("ui.comma")))}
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
            {offs && <th scope="col" className="sheet-num">{t("vat.off")}</th>}
            {taxed && <th scope="col" className="sheet-num">{t("vat.rate")}</th>}
            <th scope="col" className="sheet-num">{t("sales.dlg.c.total")}</th>
          </tr>
        </thead>
        <tbody>
          {inTypedOrder(invoice.items).map((i, n) => (
            <tr key={i.id}>
              <td className="sheet-n num">{n + 1}</td>
              <td><bdi>{i.product_name}</bdi> <span className="sheet-code num">{i.product_sku}</span>{i.lots && i.lots.length > 0 && <p className="sheet-code"><bdi>{lotsText(i.lots, i.tracking === "serial", quantityText, (day) => isoDateText(day, lang), t("ui.comma"))}</bdi></p>}</td>
              <td className="sheet-num"><span className="num">{quantityText(asWritten(i).quantity)}</span> <bdi>{asWritten(i).unit}</bdi></td>
              <td className="sheet-num"><span className="num">{decimalText(asWritten(i).price)}</span></td>
              {offs && <td className="sheet-num"><span className="num">{Number(i.discount_percent) ? quantityText(i.discount_percent) + "%" : "—"}</span></td>}
              {taxed && <td className="sheet-num">{i.tax_category === "S" ? <span className="num">{quantityText(i.tax_rate)}%</span> : t("vat.c." + i.tax_category)}</td>}
              <td className="sheet-num"><span className="num">{decimalText(toCents(i.line_total) + toCents(i.discount_share))}</span></td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="sheet-foot">
        <div>{data.code && <img className="sheet-qr" src={data.code} alt="" />}{invoice.notes && <><h3>{t("ui.notes")}</h3><p className="doc-notes" dir="auto">{invoice.notes}</p></>}</div>
        <dl>
          {totals.map((r) => <div key={r.key} className={r.kind === "sum" ? "sheet-total" : undefined}><dt>{r.label}</dt><dd>{r.value}</dd></div>)}
        </dl>
      </div>
      <div className="sheet-signs"><p>{t("print.issuedBy")}</p><p>{t("print.receivedBy")}</p></div>
    </article>,
    document.body
  );
}
