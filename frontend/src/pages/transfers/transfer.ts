import type { LotEntry, TrackedOn, Tracking } from "../../components/documents/lots";

export type TransferStatus = "pending" | "approved" | "rejected" | "withdrawn";

export interface TransferRow {
  id: string;
  number: string;
  status: TransferStatus;
  source_name: string;
  destination_name: string;
  requested_by_name: string;
  created_at: string;
}

interface Place {
  id: string;
  name: string;
  branch_name: string;
}

export interface TransferLine {
  id: number;
  product: string;
  product_name: string;
  product_sku: string;
  unit_name: string;
  quantity: string;
  lots: LotEntry[];
  tracking: Tracking;
  tracked_on: TrackedOn;
  /** What the source warehouse can give now; only for whoever decides. */
  available: string | null;
}

/** A request to move stock, as the API sends it. The server says who may decide it. */
export interface TransferRequest {
  id: string;
  number: string;
  status: TransferStatus;
  source_warehouse: Place;
  destination_warehouse: Place;
  keeper_name: string | null;
  notes: string;
  requested_by_name: string;
  created_at: string;
  decided_by_name: string | null;
  decided_at: string | null;
  reason: string;
  /** The posted transfer that moved the stock. */
  transfer: string | null;
  transfer_code: string | null;
  can_decide: boolean;
  can_withdraw: boolean;
  lines: TransferLine[];
}

export const TRANSFERS_PATH = "/inventory/transfer-requests/";
export const TRANSFERS = "/transfers";
