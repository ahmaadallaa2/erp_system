import type { ReactNode } from "react";
import { decimalText, quantityText, toCents } from "../../../lib/decimal";
import { currencyLabel } from "../../../lib/format";
import { useI18n } from "../../../lib/i18n";
import type { InvoiceDetail } from "../lib/invoice";

interface Row {
  key: string;
  label: string;
  value: ReactNode;
  kind?: "sum" | "due";
}

/** The figures under an invoice, for the page and for the printed sheet. A part that is zero is left out. */
export function useInvoiceTotals(invoice: InvoiceDetail): Row[] {
  const { t } = useI18n();
  const cur = currencyLabel(t);
  const money = (cents: string | bigint) => <><span className="num">{decimalText(cents)}</span> {cur}</>;
  const [shipping, clearance, discount, net, tax] = [invoice.shipping, invoice.clearance, invoice.discount, invoice.net, invoice.tax].map(toCents);
  const broken = discount > 0n || tax > 0n || invoice.items.some((i) => i.tax_category);
  const rows: Row[] = [];
  if (broken || shipping + clearance > 0n) rows.push({ key: "goods", label: t("doc.goods"), value: money(net + discount - shipping - clearance) });
  if (discount > 0n) rows.push({ key: "discount", label: t("vat.discount"), value: <><span className="num" dir="ltr">{decimalText(-discount)}</span> {cur}</> });
  if (shipping > 0n) rows.push({ key: "shipping", label: t("doc.shipping"), value: money(shipping) });
  if (clearance > 0n) rows.push({ key: "clearance", label: t("doc.clearance"), value: money(clearance) });
  if (invoice.items.some((i) => i.tax_category)) {
    rows.push({ key: "net", label: t("vat.net"), value: money(net) });
    const rate = invoice.items.find((i) => i.tax_category === "S")?.tax_rate;
    rows.push({ key: "tax", label: rate ? t("vat.tax.rate", { rate: quantityText(rate) }) : t("vat.tax"), value: money(tax) });
  }
  rows.push({ key: "total", label: t(tax > 0n ? "vat.total" : "sales.c.total"), value: money(invoice.total), kind: "sum" });
  if (toCents(invoice.returned) > 0n) rows.push({ key: "returned", label: t("ret.returned"), value: <><span className="num" dir="ltr">{decimalText(-toCents(invoice.returned))}</span> {cur}</> });
  if (invoice.status === "posted") {
    rows.push({ key: "paid", label: t("doc.paid"), value: money(invoice.paid) });
    rows.push({ key: "due", label: t("doc.due"), value: money(invoice.due), kind: "due" });
  }
  return rows;
}

export function InvoiceTotals({ invoice }: { invoice: InvoiceDetail }) {
  return (
    <div className="totals">
      {useInvoiceTotals(invoice).map((r) => <div key={r.key} className={"totals__row" + (r.kind ? " totals__row--" + r.kind : "")}><span>{r.label}</span><span>{r.value}</span></div>)}
    </div>
  );
}
