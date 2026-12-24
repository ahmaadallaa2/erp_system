import { apiRequest } from "../../lib/api";
import type { Invoice, Party } from "../invoices/lib/data";
import { loadPurchases } from "../purchases/purchasesApi";
import { loadSales } from "../sales/salesApi";

/** GET /api/dashboard/summary/ (backend/apps/core/api/dashboard.py). All-time totals of posted documents, scoped to the user's company and branch. Amounts are decimal strings. */
interface ApiSummary {
  total_sales: string;
  total_purchases: string;
  customers_receivable: string;
  suppliers_payable: string;
  inventory_items: number;
  low_stock_products: number;
}

export interface DashboardInvoice extends Invoice {
  kind: "sale" | "purchase";
  partyName: string;
}

export interface DashboardData {
  sales: number;
  purchases: number;
  receivable: number;
  payable: number;
  lowStock: number;
  /** Draft sales and purchase invoices, newest first. */
  drafts: DashboardInvoice[];
  /** Every sales and purchase invoice (drafts and posted), newest first. */
  invoices: DashboardInvoice[];
}

export const NO_DASHBOARD: DashboardData = { sales: 0, purchases: 0, receivable: 0, payable: 0, lowStock: 0, drafts: [], invoices: [] };

function withNames(list: Invoice[], parties: Party[], kind: DashboardInvoice["kind"]): DashboardInvoice[] {
  const names = new Map(parties.map((p) => [p.id, p.ar]));
  return list.map((i) => ({ ...i, kind, partyName: names.get(i.party) ?? "—" }));
}

/**
 * Everything the dashboard shows, from the same endpoints the Sales and Purchases pages use plus the summary.
 * Nothing is computed from sample data: a figure the API does not provide is not shown.
 */
export async function loadDashboard(access: string): Promise<DashboardData> {
  const [summary, sales, purchases] = await Promise.all([
    apiRequest<ApiSummary>("/dashboard/summary/", access),
    loadSales(access),
    loadPurchases(access),
  ]);
  const invoices = [...withNames(sales.invoices, sales.parties, "sale"), ...withNames(purchases.invoices, purchases.parties, "purchase")].sort(
    (a, b) => b.date.localeCompare(a.date) || b.no.localeCompare(a.no),
  );
  return {
    sales: Number(summary.total_sales),
    purchases: Number(summary.total_purchases),
    receivable: Number(summary.customers_receivable),
    payable: Number(summary.suppliers_payable),
    lowStock: summary.low_stock_products,
    drafts: invoices.filter((i) => i.status === "draft"),
    invoices,
  };
}
