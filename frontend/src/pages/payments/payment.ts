import type { Account } from "../../lib/refData";
import type { DocStatus } from "../invoices/lib/invoice";
import type { InvoiceKind } from "../invoices/lib/kind";

export type PaymentType = "inbound" | "outbound";

/** A receipt (inbound) or a payment to a supplier (outbound), as the API sends it. */
export interface Payment {
  id: string;
  voucher_number: string;
  payment_type: PaymentType;
  /** Money that goes back: to a customer (outbound), or from a supplier (inbound). */
  is_refund: boolean;
  payment_method: "cash" | "bank";
  partner: string;
  partner_name: string;
  /** The sales rep who collected it, for the money of a customer. */
  sales_rep: string | null;
  sales_rep_name: string | null;
  cost_center: string | null;
  cost_center_name: string | null;
  branch: string;
  branch_name: string;
  account: string;
  account_name: string;
  amount: string;
  allocated_amount: string;
  unallocated_amount: string;
  date: string;
  status: DocStatus;
  reference: string;
  notes: string;
  journal_entry_id: string | null;
  posted_at: string | null;
  cancelled_at: string | null;
  cancellation_reason: string;
}

/** The invoices each type settles, and who is on the other side. */
export const SETTLES: Record<PaymentType, { kind: InvoiceKind; side: "customer" | "supplier"; invoiceType: "sales" | "purchase" }> = {
  inbound: { kind: "sales", side: "customer", invoiceType: "sales" },
  outbound: { kind: "purchases", side: "supplier", invoiceType: "purchase" },
};

/** Who is on the other side: a refund goes to the side that usually pays. */
export const sideOf = (type: PaymentType, refund: boolean) => (refund ? SETTLES[type === "inbound" ? "outbound" : "inbound"].side : SETTLES[type].side);
/** Dictionary key of what the voucher is called. */
export const titleKey = (type: PaymentType, refund: boolean) => (refund ? "pay.refund." : "pay.title.") + type;

/**
 * Accounts the backend posts to by itself (accounting_service.py): receivables and inventory. They are assets too, but
 * money is never received into them.
 */
const NOT_MONEY = new Set(["1003", "1004"]);
/** An account that holds money: cash or a bank. */
export const isMoney = (a: Account): boolean => a.account_type === "asset" && !a.is_system && !NOT_MONEY.has(a.code);
