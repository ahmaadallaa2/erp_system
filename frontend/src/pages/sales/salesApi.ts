import { apiRequest } from "../../lib/api";
import type { Invoice, InvoiceStatus, Party } from "../invoices/lib/data";

/** A customer as the partners API sends it. */
interface ApiCustomer {
  id: string;
  name: string;
}

/** A sales invoice as the sales API sends it (list item). Amounts are decimal strings. */
interface ApiSalesInvoice {
  id: string;
  invoice_number: string;
  customer: string;
  date: string;
  status: "draft" | "posted" | "cancelled";
  total_amount: string;
}

export interface SalesData {
  invoices: Invoice[];
  parties: Party[];
}

/**
 * The sales list and the customers on it. The API has one name per customer, so it is used for both languages.
 * Cancelled invoices are left out: the page has tabs for drafts and posted invoices only.
 */
export async function loadSales(access: string): Promise<SalesData> {
  const [customers, invoices] = await Promise.all([
    apiRequest<ApiCustomer[]>("/partners/partners/customers/", access),
    apiRequest<ApiSalesInvoice[]>("/sales/invoices/", access),
  ]);
  return {
    parties: customers.map((c) => ({ id: c.id, ar: c.name, en: c.name })),
    invoices: invoices
      .filter((i) => i.status === "draft" || i.status === "posted")
      .map((i) => ({
        id: i.id,
        no: i.invoice_number,
        date: i.date,
        party: i.customer,
        status: i.status as InvoiceStatus,
        cents: Math.round(Number(i.total_amount) * 100),
      })),
  };
}

/** Posts a draft sales invoice. The server checks the rules; a refused post comes back as an error. */
export async function postSalesInvoice(id: string, access: string): Promise<Partial<Invoice>> {
  const posted = await apiRequest<Partial<ApiSalesInvoice>>(`/sales/invoices/${id}/post/`, access, { method: "POST" });
  const patch: Partial<Invoice> = {};
  if (typeof posted.date === "string") patch.date = posted.date;
  if (typeof posted.total_amount === "string") patch.cents = Math.round(Number(posted.total_amount) * 100);
  return patch;
}
