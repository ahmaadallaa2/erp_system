import { apiRequest } from "../../lib/api";
import type { Invoice, InvoiceStatus, Party } from "../invoices/lib/data";

/** A supplier as the partners API sends it. */
interface ApiSupplier {
  id: string;
  name: string;
}

/** A purchase invoice as the purchases API sends it (list item). Amounts are decimal strings. */
interface ApiPurchaseInvoice {
  id: string;
  invoice_number: string;
  supplier: string;
  invoice_date: string;
  status: "draft" | "posted" | "cancelled";
  total_amount: string;
}

export interface PurchasesData {
  invoices: Invoice[];
  parties: Party[];
}

/**
 * The purchase list and the suppliers on it. The API has one name per supplier, so it is used for both languages.
 * Cancelled invoices are left out: the page has tabs for drafts and posted invoices only.
 */
export async function loadPurchases(access: string): Promise<PurchasesData> {
  const [suppliers, invoices] = await Promise.all([
    apiRequest<ApiSupplier[]>("/partners/partners/suppliers/", access),
    apiRequest<ApiPurchaseInvoice[]>("/purchases/invoices/", access),
  ]);
  return {
    parties: suppliers.map((s) => ({ id: s.id, ar: s.name, en: s.name })),
    invoices: invoices
      .filter((i) => i.status === "draft" || i.status === "posted")
      .map((i) => ({
        id: i.id,
        no: i.invoice_number,
        date: i.invoice_date,
        party: i.supplier,
        status: i.status as InvoiceStatus,
        cents: Math.round(Number(i.total_amount) * 100),
      })),
  };
}

/** Posts a draft purchase invoice. The server checks the rules; a refused post comes back as an error. */
export async function postPurchaseInvoice(id: string, access: string): Promise<Partial<Invoice>> {
  const posted = await apiRequest<Partial<ApiPurchaseInvoice>>(`/purchases/invoices/${id}/post/`, access, { method: "POST" });
  const patch: Partial<Invoice> = {};
  if (typeof posted.invoice_date === "string") patch.date = posted.invoice_date;
  if (typeof posted.total_amount === "string") patch.cents = Math.round(Number(posted.total_amount) * 100);
  return patch;
}
