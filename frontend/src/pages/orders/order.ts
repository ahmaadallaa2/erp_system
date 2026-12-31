import type { ApiLine } from "../../components/documents/lines";
import type { InvoiceDetail, InvoiceLineItem } from "../invoices/lib/invoice";
import type { InvoiceKind } from "../invoices/lib/kind";

export const ORDERS_PATH = "/orders/";
/** Quotations are under Sales, and purchase orders under Purchases. */
export const ordersHref = (kind: InvoiceKind) => `/orders?kind=${kind}`;

export const ORDER_TABS = ["all", "draft", "open", "done", "closed"] as const;

export interface OrderRow {
  id: string;
  kind: InvoiceKind;
  number: string;
  status: "draft" | "open" | "closed";
  /** How much of it is on invoices. */
  progress: "none" | "some" | "all";
  /** Open, not finished, and past `until`. */
  is_past: boolean;
  date: string;
  /** A quotation: valid until. A purchase order: expected on. */
  until: string | null;
  partner: string;
  partner_name: string;
  branch: string;
  branch_name: string;
  total_amount: string;
}

export interface OrderLine extends Omit<ApiLine, "id" | "created_at"> {
  id: number;
  invoiced: string;
  left: string;
  unit_price: string;
  discount_percent: string;
  discount_share: string;
  tax_category: string;
  tax_rate: string;
  line_total: string;
}

/** A quotation to a customer, or a purchase order to a supplier. */
export interface Order extends OrderRow {
  sales_rep: string | null;
  sales_rep_name: string | null;
  warehouse: string | null;
  warehouse_name: string | null;
  has_vat: boolean;
  discount_amount: string;
  net_amount: string;
  tax_amount: string;
  notes: string;
  created_by_name: string | null;
  opened_by_name: string | null;
  opened_at: string | null;
  closed_at: string | null;
  closing_reason: string;
  lines: OrderLine[];
  invoices: { id: string; number: string; status: "draft" | "posted" | "cancelled"; total_amount: string; date: string }[];
}

/** The lines as the shared editor and tables read them; the server sends them in the order they were typed. */
export const linesOf = (order: Order) => order.lines.map((l) => ({ ...l, id: String(l.id), created_at: "", tax_amount: "0", returned_quantity: "0" }) as InvoiceLineItem);

/** The order in the shape of an invoice, for the totals and the printed sheet they share. */
export const asInvoice = (order: Order): InvoiceDetail => ({
  id: order.id,
  number: order.number,
  status: "draft",
  date: order.date,
  dueDate: null,
  overdue: false,
  party: { id: order.partner, name: order.partner_name },
  rep: null, center: null,
  branch: { id: order.branch, name: order.branch_name },
  warehouse: null,
  discount: order.discount_amount,
  net: order.net_amount,
  tax: order.tax_amount,
  total: order.total_amount,
  returned: "0",
  paid: "0",
  due: "0",
  payment: "unpaid",
  entry: null,
  postedAt: null,
  cancelledAt: null,
  cancelReason: "",
  notes: order.notes,
  items: linesOf(order),
  supplierNumber: "",
  shipping: "0",
  clearance: "0",
  hasVat: order.has_vat,
});
