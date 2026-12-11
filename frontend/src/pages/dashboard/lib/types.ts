export interface Filters {
  from: number;
  to: number;
  seg: string; // "all" or a segment id
}

export type TxKind = "sale" | "purchase";
export type TxStatus = "paid" | "due" | "overdue" | "draft";

export interface Invoice {
  no: string;
  kind: TxKind;
  month: number;
  day: number;
  ord: number;
  customer: string;
  seg: string;
  amount: number;
  status: TxStatus;
  branch: string;
}

export interface MonthRow {
  m: number;
  key: string;
  partial: boolean;
  sales: number;
  purchases: number;
  opex: number;
  net: number;
  priorNet: number;
  recv: number;
  pay: number;
}

export interface CustomerBalance {
  id: string;
  name: string;
  balance: number;
  pct: number;
}

export interface MixItem {
  id: string;
  key: string;
  idx: number;
  value: number;
  pct: number;
}

export interface LowStockItem {
  key: string;
  seg: string;
  qty: number;
  min: number;
  unit: string;
}

export interface Metrics {
  rows: MonthRow[];
  sales: number;
  purchases: number;
  opex: number;
  expenses: number;
  net: number;
  recv: number;
  pay: number;
  trend: { sales: number; purchases: number; recv: number; pay: number; net: number };
  customers: CustomerBalance[];
  others: { balance: number; pct: number };
  mix: MixItem[];
  opexBreakdown: { key: string; value: number }[];
  lowStock: LowStockItem[];
  inventoryTotal: number;
  drafts: Invoice[];
  hasPartial: boolean;
}
