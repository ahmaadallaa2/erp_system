/*
 * Models of the Inventory lists. The page loads them from the API (see inventoryApi.ts).
 * A balance is per product and warehouse. The API does not expose branch names, so the lists are grouped by
 * warehouse (a "place").
 */

export type StockStatus = "in" | "low" | "out";
export type MoveType = "in" | "out" | "transfer";

export interface Named {
  ar: string;
  en: string;
}

/** A warehouse: where stock is kept. */
export interface Place {
  id: string;
  name: Named;
}

export interface Balance {
  /** One row per product and warehouse. */
  id: string;
  /** Id of the product: the same product has one row in each warehouse. */
  product: string;
  code: string; // "P-001"
  name: Named;
  /** Id of the place (warehouse) holding the stock. */
  branch: string;
  status: StockStatus;
  /** The quantity at which this warehouse is low on it, as the server writes it. */
  reorder: string;
  qty: number;
  unit: Named;
  /** Quantity × average cost, in cents. */
  /** Null for a user who may not see cost. */
  valueCents: number | null;
}

/**
 * At or under the reorder point, out of stock included: the rule of the dashboard total (low_stock_products) and of the
 * stock balance endpoint's low_stock filter. The badge still tells low and out of stock apart.
 */
export const isLowStock = (b: Balance): boolean => b.status !== "in";

export interface Movement {
  id: string;
  status: "draft" | "posted" | "cancelled";
  no: string; // "ST-0042"
  /** Date as YYYY-MM-DD. */
  date: string;
  type: MoveType;
  /** Id of the place; for a transfer, the source. */
  branch: string;
  /** Transfers only: the destination place. */
  to?: string;
  items: number;
  /** The invoice behind the movement; transfers have none. */
  ref: string | null;
}
