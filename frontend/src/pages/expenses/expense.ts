import type { DocStatus } from "../invoices/lib/invoice";

export const EXPENSES = "/expenses";
export const EXPENSES_PATH = "/accounting/expenses/";

/** Money spent on something other than goods, as the API sends it. */
export interface Expense {
  id: string;
  number: string;
  date: string;
  status: DocStatus;
  branch: string;
  branch_name: string;
  account: string;
  account_name: string;
  paid_from: string;
  paid_from_name: string;
  cost_center: string | null;
  cost_center_name: string | null;
  amount: string;
  /** The amount includes VAT, and this much of it is VAT. */
  has_vat: boolean;
  tax_amount: string;
  payee: string;
  reference: string;
  notes: string;
  journal_entry: string | null;
  posted_at: string | null;
  cancelled_at: string | null;
  cancellation_reason: string;
}
