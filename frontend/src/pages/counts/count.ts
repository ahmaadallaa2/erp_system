export const COUNTS = "/stock-counts";
export const COUNTS_PATH = "/inventory/stock-counts/";

export interface CountRow {
  id: string;
  number: string;
  status: "draft" | "posted";
  date: string;
  warehouse_name: string;
  category_name: string | null;
  created_by_name: string;
}

export interface CountLine {
  product: string;
  product_name: string;
  product_sku: string;
  unit_name: string;
  counted: string | null;
  /** Null for whoever counts without posting: they write what is there and are not shown what should be there. */
  expected: string | null;
  difference: string | null;
}

export interface StockCount extends CountRow {
  notes: string;
  /** The posted receipt of what was found, and the posted issue of what was missing. */
  receipt: string | null;
  issue: string | null;
  posted_by_name: string | null;
  posted_at: string | null;
  lines: CountLine[];
  summary: { over: number; under: number; uncounted: number; over_value: string; under_value: string } | null;
}
