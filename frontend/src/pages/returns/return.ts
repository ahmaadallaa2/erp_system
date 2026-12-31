import type { LotEntry, TrackedOn, Tracking } from "../../components/documents/lots";
import type { InvoiceKind } from "../invoices/lib/kind";

export const RETURNS_PATH = "/returns/";

/** Returns of sales are under Sales, and of purchases under Purchases. */
export const returnsHref = (kind: InvoiceKind) => `/returns?kind=${kind}`;

export interface ReturnRow {
  id: string;
  kind: InvoiceKind;
  number: string;
  status: "draft" | "posted";
  date: string;
  partner_name: string;
  invoice: string;
  invoice_number: string;
  branch_name: string;
  total_amount: string;
}

export interface ReturnLine {
  /** The line of the invoice. */
  item: string;
  product_name: string;
  product_sku: string;
  unit_name: string;
  quantity: string;
  lots: LotEntry[];
  tracking: Tracking;
  tracked_on: TrackedOn;
  /** After the discounts of the invoice, before VAT. */
  net_amount: string;
  tax_category: string;
  tax_rate: string;
}

/** Goods of an invoice that go back: a credit note to a customer, or a return to a supplier. */
export interface InvoiceReturn extends ReturnRow {
  sales_rep: string | null;
  sales_rep_name: string | null;
  partner: string;
  branch: string;
  /** Null when the goods did not move, as when they are damaged. */
  warehouse: string | null;
  warehouse_name: string | null;
  reason: string;
  net_amount: string;
  tax_amount: string;
  journal_entry: string | null;
  stock_transaction: string | null;
  /** What the partner can be refunded, or can refund, now. */
  refundable: string;
  posted_by_name: string | null;
  posted_at: string | null;
  created_at: string;
  lines: ReturnLine[];
}

/** A line of the invoice, and what of it can still be returned. */
export interface ReturnableLine {
  item: string;
  product: string;
  product_name: string;
  product_sku: string;
  unit_name: string;
  is_service: boolean;
  /** The numbers of the invoice that can still come back. */
  lots: LotEntry[];
  tracking: Tracking;
  tracked_on: TrackedOn;
  quantity: string;
  left: string;
  line_total: string;
  tax_rate: string;
}
