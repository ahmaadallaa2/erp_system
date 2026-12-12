/*
 * Models of the Inventory lists (Figma inventory_page). The page loads them from the API (see inventoryApi.ts).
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
  code: string; // "P-001"
  name: Named;
  /** Id of the place (warehouse) holding the stock. */
  branch: string;
  status: StockStatus;
  qty: number;
  unit: Named;
  /** Quantity × average cost, in cents. */
  valueCents: number;
}

export interface Movement {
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
