import type { ApiLine } from "../../../components/documents/lines";
import { api } from "../../../lib/api";
import type { InvoiceKind } from "./kind";

export type DocStatus = "draft" | "posted" | "cancelled";

export interface InvoiceLineItem extends ApiLine {
  unit_price: string;
  discount_percent: string;
  /** Its part of the discount of the invoice. */
  discount_share: string;
  tax_category: string;
  tax_rate: string;
  tax_amount: string;
  returned_quantity: string;
  /** After every discount, before VAT. */
  line_total: string;
}

/** One invoice, with the same names for sales and purchases. Amounts are decimal strings, shown as they come. */
export interface InvoiceDetail {
  id: string;
  number: string;
  status: DocStatus;
  date: string;
  /** The day it has to be paid, when one was agreed. */
  dueDate: string | null;
  overdue: boolean;
  party: { id: string; name: string };
  /** Sales only. */
  rep: { id: string; name: string } | null;
  /** The cost center its income and expenses belong to. */
  center: { id: string; name: string } | null;
  branch: { id: string; name: string };
  warehouse: { id: string; name: string } | null;
  /** On the whole invoice, before VAT. */
  discount: string;
  /** Before VAT. */
  net: string;
  tax: string;
  total: string;
  /** What came back, with VAT. */
  returned: string;
  paid: string;
  due: string;
  payment: "unpaid" | "partially_paid" | "paid";
  entry: string | null;
  postedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string;
  notes: string;
  items: InvoiceLineItem[];
  /** Purchases only. */
  supplierNumber: string;
  shipping: string;
  clearance: string;
  /** The supplier charged VAT. */
  hasVat: boolean;
}

interface ApiInvoice {
  id: string;
  invoice_number: string;
  status: DocStatus;
  date?: string;
  invoice_date?: string;
  due_date: string | null;
  is_overdue: boolean;
  customer?: string;
  customer_name?: string;
  sales_rep?: string | null;
  sales_rep_name?: string | null;
  cost_center?: string | null;
  cost_center_name?: string | null;
  supplier?: string;
  supplier_name?: string;
  branch: string;
  branch_name: string;
  warehouse: string | null;
  warehouse_name: string | null;
  discount_amount: string;
  net_amount: string;
  tax_amount: string;
  total_amount: string;
  returned_amount: string;
  amount_paid: string;
  amount_due: string;
  payment_status: InvoiceDetail["payment"];
  journal_entry_id: string | null;
  posted_at: string | null;
  cancelled_at: string | null;
  cancellation_reason: string;
  notes: string | null;
  vendor_bill_number?: string | null;
  shipping_cost?: string;
  clearance_cost?: string;
  has_vat?: boolean;
  items: InvoiceLineItem[];
}

function toDetail(i: ApiInvoice): InvoiceDetail {
  return {
    id: i.id,
    number: i.invoice_number,
    status: i.status,
    date: i.date ?? i.invoice_date ?? "",
    dueDate: i.due_date,
    overdue: i.is_overdue,
    party: { id: i.customer ?? i.supplier ?? "", name: i.customer_name ?? i.supplier_name ?? "" },
    rep: i.sales_rep ? { id: i.sales_rep, name: i.sales_rep_name ?? "" } : null,
    center: i.cost_center ? { id: i.cost_center, name: i.cost_center_name ?? "" } : null,
    branch: { id: i.branch, name: i.branch_name },
    warehouse: i.warehouse ? { id: i.warehouse, name: i.warehouse_name ?? "" } : null,
    discount: i.discount_amount,
    net: i.net_amount,
    tax: i.tax_amount,
    total: i.total_amount,
    returned: i.returned_amount,
    paid: i.amount_paid,
    due: i.amount_due,
    payment: i.payment_status,
    entry: i.journal_entry_id,
    postedAt: i.posted_at,
    cancelledAt: i.cancelled_at,
    cancelReason: i.cancellation_reason,
    notes: i.notes ?? "",
    items: i.items,
    supplierNumber: i.vendor_bill_number ?? "",
    shipping: i.shipping_cost ?? "0.00",
    clearance: i.clearance_cost ?? "0.00",
    hasVat: i.has_vat ?? true,
  };
}

export const invoicePath = (kind: InvoiceKind, id: string) => `/${kind}/invoices/${id}/`;

export async function loadInvoice(kind: InvoiceKind, id: string): Promise<InvoiceDetail> {
  return toDetail(await api.get<ApiInvoice>(invoicePath(kind, id)));
}

/** The words that differ between the two kinds. */
export const SIDE = {
  sales: { side: "customer", price: "sale_price", dateField: "date", nav: "/sales" },
  purchases: { side: "supplier", price: "cost_price", dateField: "invoice_date", nav: "/purchases" },
} as const;
