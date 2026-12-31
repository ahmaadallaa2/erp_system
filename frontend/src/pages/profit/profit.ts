import type { ApiPage } from "../../lib/paged";

export const PROFIT_PATH = "/sales/profit/";
export const LINES_PATH = "/sales/profit/lines/";
export const GROUPS = ["product", "invoice", "category", "customer", "rep", "branch", "month"] as const;
export type Group = (typeof GROUPS)[number];
/** The report, and the lines that need a look. */
export const VIEWS = ["report", "below_cost", "no_cost", "service"] as const;
export type View = (typeof VIEWS)[number];

export interface Figures {
  /** Without VAT, after discounts and returns. */
  sales: string;
  sales_with_cost: string;
  cost: string;
  /** Of the sales with a known cost. */
  profit: string;
  /** Percent; null without such sales. */
  margin: string | null;
  sales_without_cost: string;
  quantity: string;
  invoice_count: number;
}

export interface ProfitRow extends Figures {
  /** Of the product, the invoice...; the first day of a month. Null for what has none, as sales without a rep. */
  id: string | null;
  name: string;
  code: string;
  date: string;
}

interface LedgerFigure {
  report: string;
  ledger: string;
  /** Returns and cancellations, which the ledger counts on their own day. */
  other_days: string;
  other_entries: string;
  /** Zero, unless something is wrong. */
  difference: string;
}

export interface ProfitPage extends ApiPage<ProfitRow> {
  start_date: string;
  end_date: string;
  totals: Figures;
  ledger: { sales: LedgerFigure; cost: LedgerFigure } | null;
}

export interface ProfitLine {
  id: string;
  invoice: string;
  number: string;
  date: string;
  customer_name: string;
  product: string;
  product_name: string;
  sku: string;
  quantity: string;
  unit_price: string;
  unit_cost: string | null;
  sales: string;
  profit: string | null;
}
