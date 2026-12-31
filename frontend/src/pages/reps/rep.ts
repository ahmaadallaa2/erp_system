export const REPS_PATH = "/sales/reps/";
export const TARGETS_PATH = "/sales/targets/";
export const COLLECTIONS_PATH = "/sales/collections/";

/** What a rep should sell in a month, or what a customer should buy, with what was achieved. */
export interface Target {
  id: string;
  /** The first day of the month. */
  month: string;
  sales_rep: string | null;
  sales_rep_name: string | null;
  customer: string | null;
  customer_name: string | null;
  amount: string;
  invoice_count: number;
  achieved_amount: string;
  achieved_count: number;
  /** Null when the target does not ask for it. */
  amount_percent: string | null;
  count_percent: string | null;
  can_edit: boolean;
}

/** Money of customers that a rep collected. `id` is null for receipts without a rep. */
export interface Collection {
  id: string | null;
  name: string;
  receipt_count: number;
  received: string;
  refunded: string;
  net: string;
}

export interface Collections {
  start_date: string;
  end_date: string;
  rows: Collection[];
  totals: Collection;
}

/** "2026-10-01" as the value of a month input, and back. */
export const monthOf = (day: string): string => day.slice(0, 7);
export const firstOf = (month: string): string => month + "-01";
