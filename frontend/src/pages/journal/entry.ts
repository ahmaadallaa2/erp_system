import type { DocStatus } from "../invoices/lib/invoice";

export const JOURNAL_TYPES = ["sale", "purchase", "cash", "bank", "general"] as const;

/** A row of GET /api/accounting/journal-entries/. Debit and credit are equal on a posted entry. */
export interface EntryRow {
  id: string;
  entry_number: string;
  date: string;
  status: DocStatus;
  reference: string | null;
  description: string | null;
  /** Null for an entry of the whole company. */
  branch: string | null;
  journal: { id: string; code: string; name: string; type: (typeof JOURNAL_TYPES)[number] };
  total_debit: string;
  total_credit: string;
}

export interface Entry extends EntryRow {
  items: {
    id: string;
    account_code: string;
    account_name: string;
    partner_id?: string;
    partner_name?: string;
    cost_center: string | null;
    cost_center_name: string | null;
    debit: string;
    credit: string;
    description: string | null;
  }[];
  /** The document that created the entry. A reversal and a manual entry have none. */
  source: { type: "sales_invoice" | "purchase_invoice" | "payment" | "expense" | "stock_transaction" | "invoice_return"; id: string } | null;
  /** Written in the app, so it can be changed as a draft and reversed when it is posted. */
  is_manual: boolean;
  reversal_of: string | null;
  reversed_by: string | null;
}

/** Where each kind of document opens, and the permission it needs. */
export const SOURCES = {
  sales_invoice: { path: "/sales/", needs: "sales.invoice.view" },
  purchase_invoice: { path: "/purchases/", needs: "purchases.invoice.view" },
  payment: { path: "/payments/", needs: "accounting.payment.view" },
  invoice_return: { path: "/returns/", needs: "accounting.journal_entry.view" },
  stock_transaction: { path: "/inventory/transactions/", needs: "inventory.stock_transaction.view" },
  expense: { path: "/expenses/", needs: "accounting.expense.view" },
} as const;
