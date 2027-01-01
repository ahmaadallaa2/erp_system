import { apiRequest } from "../../lib/api";
import { today } from "../../lib/dates";
import { queryString } from "../../lib/paged";

/* The replies of GET /api/dashboard/<view>/ (docs/03-as-is/api-reference.md). Amounts and percentages are decimal text
   that the server worked out; the pages print them and never recalculate. */

export type View = "overview" | "sales" | "purchases" | "inventory" | "finance";

export interface ApiFigure {
  value: string | null;
  /** Null when the period before has no documents. */
  previous: string | null;
  change_percent: string | null;
}

export interface ApiCount {
  value: number;
  previous: number | null;
  change_percent: string | null;
}

export interface Month {
  month: string;
  start_date: string;
  end_date: string;
  partial: boolean;
}

export type InvoiceMonth = Month & { total: string; count: number };
export type SalesMonth = InvoiceMonth & { year_earlier: string | null };
export type NetProfitMonth = Month & { net_profit: string };
export type ProfitMonth = NetProfitMonth & { revenue: string; cost_of_goods: string; expenses: string };
export type CashMonth = Month & { money_in: string; money_out: string; net: string };
export type StockMonth = Month & { quantity_in: string; quantity_out: string };

export interface ShareRow {
  id: string | null;
  name: string | null;
  total: string;
  share: string | null;
}
export type PartnerRow = ShareRow & { id: string; count: number };

interface ApiProduct {
  id: string;
  name: string;
  sku: string | null;
  unit: string | null;
  quantity: string;
}
export type ProductRow = ApiProduct & { total: string; share: string | null };
export type LowStockRow = ApiProduct & { warehouse_id: string; warehouse_name: string; reorder_point: string };
export type NotSoldRow = ApiProduct & { value: string; last_sale: string | null };

export interface InvoiceTotals {
  total: ApiFigure;
  count: ApiCount;
  average: ApiFigure;
  unpaid: string;
  monthly: InvoiceMonth[];
}

export interface Cash {
  money_in: ApiFigure;
  money_out: ApiFigure;
  net: ApiFigure;
  monthly: CashMonth[];
}

export interface Ages {
  total: string;
  unallocated_payments: string | null;
  ages: { age: string; total: string; count: number; share: string | null }[];
}

/** What every view has. */
export interface ViewBase {
  as_of: string;
  start_date: string;
  end_date: string;
  previous_start_date: string;
  previous_end_date: string;
  /** Codes of limits to show with the figures: `dv.note.<code>` in the dictionary. */
  notes: string[];
}

export interface Overview extends ViewBase {
  sales: InvoiceTotals | null;
  purchases: InvoiceTotals | null;
  profit: { net_profit: ApiFigure; monthly: NetProfitMonth[] } | null;
  cash: Cash | null;
  inventory: { value: string; items: number; low_stock_count: number } | null;
}

export interface SalesView extends ViewBase {
  revenue: ApiFigure;
  invoice_count: ApiCount;
  average_invoice: ApiFigure;
  unpaid: string;
  monthly: SalesMonth[];
  top_customers: PartnerRow[];
  top_products: ProductRow[];
  categories: ShareRow[];
  branches: ShareRow[];
}

type SharedFigure = ApiFigure & { share: string | null };

export interface PurchasesView extends ViewBase {
  total: ApiFigure;
  invoice_count: ApiCount;
  average_invoice: ApiFigure;
  unpaid: string;
  monthly: InvoiceMonth[];
  shipping: SharedFigure;
  clearance: SharedFigure;
  top_suppliers: PartnerRow[];
  top_products: ProductRow[];
}

export interface InventoryView extends ViewBase {
  /** The values are null for a user who may not see cost. */
  value: string | null;
  items: number;
  warehouses: ShareRow[] | null;
  categories: ShareRow[] | null;
  low_stock: { count: number; products: LowStockRow[] };
  monthly: StockMonth[] | null;
  not_sold: { days: number; since: string; count: number; value: string | null; products: NotSoldRow[] } | null;
}

export interface FinanceView extends ViewBase {
  profit: { revenue: ApiFigure; cost_of_goods: ApiFigure; expenses: ApiFigure; net_profit: ApiFigure; monthly: ProfitMonth[] };
  cash: Cash | null;
  receivables: Ages | null;
  payables: Ages | null;
}

/** The kinds of invoice that the field of days can show. */
export type Measure = "sales" | "purchases";

export interface DaysView extends ViewBase {
  measure: Measure;
  total: string;
  active_days: number;
  /** Over the days that have an invoice. */
  average: string | null;
  best: { date: string; total: string; count: number } | null;
  days: { date: string; total: string; count: number }[];
}

export interface Views {
  overview: Overview;
  sales: SalesView;
  purchases: PurchasesView;
  inventory: InventoryView;
  finance: FinanceView;
}

/** What to ask for. Without a start the server takes the last 12 months, and today is always the server's. */
export interface ViewQuery {
  start?: string;
  end?: string;
  branch?: string;
}

const DAY = "wethaq.day";

/** The day of the server, from its last reply today, in any tab; until the first one, the day of this computer. */
export function serverDay(): string {
  const [asked, day] = (localStorage.getItem(DAY) ?? "").split(" ");
  return asked === today() ? day : today();
}

export const loadDays = (measure: Measure, access: string, { start, end, branch }: ViewQuery): Promise<DaysView> =>
  apiRequest<DaysView>("/dashboard/days/" + queryString({ measure, start_date: start, end_date: end, branch }), access);

export async function loadView<V extends View>(view: V, access: string, { start, end, branch }: ViewQuery): Promise<Views[V]> {
  const reply = await apiRequest<Views[V]>(`/dashboard/${view}/` + queryString({ start_date: start, end_date: end, branch }), access);
  localStorage.setItem(DAY, today() + " " + reply.as_of);
  return reply;
}
