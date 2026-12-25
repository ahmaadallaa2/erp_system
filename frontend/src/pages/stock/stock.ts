import type { ApiLine } from "../../components/documents/lines";
import type { DocStatus } from "../invoices/lib/invoice";

export type StockType = "IN" | "OUT" | "TRANSFER";
export const STOCK_TYPES: StockType[] = ["IN", "OUT", "TRANSFER"];

export interface StockLine extends ApiLine {
  unit_cost: string;
}

/** A receipt, an issue or a transfer, as the API sends it. */
export interface StockDocument {
  id: string;
  code: string;
  transaction_type: StockType;
  /** The warehouse of the document; for a transfer, the one the stock leaves. */
  source_warehouse: string;
  destination_warehouse: string | null;
  date: string;
  status: DocStatus;
  reference: string | null;
  notes: string | null;
  posted_at: string | null;
  items: StockLine[];
}

export const STOCK_PATH = "/inventory/stock-transactions/";
/** Where the list is: the movements tab of the inventory page. */
export const STOCK_LIST = "/inventory?tab=moves";
