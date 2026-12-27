import { apiRequest } from "../../lib/api";

/** An invoice row of GET /api/dashboard/. Amounts are decimal strings. */
interface ApiInvoice {
  id: string;
  number: string;
  date: string;
  partner_name: string;
  status: "draft" | "posted" | "cancelled";
  total_amount: string;
}

interface ApiInvoices {
  posted_total: string;
  unpaid_total: string;
  /** Missing on a server older than due dates. */
  overdue_count?: number;
  draft_count: number;
  latest_drafts: ApiInvoice[];
  latest: ApiInvoice[];
}

export const PAYROLL_STEPS = ["runs_to_approve", "advances_to_approve", "runs_to_pay", "advances_to_pay"] as const;
export type PayrollStep = (typeof PAYROLL_STEPS)[number];

/** GET /api/dashboard/ (backend/apps/core/services/dashboard.py): a section the user's roles do not read is null. */
interface ApiDashboard {
  sales: ApiInvoices | null;
  purchases: ApiInvoices | null;
  inventory: { items: number; low_stock_count: number; out_of_stock_count: number } | null;
  stock_transactions: { draft_count: number } | null;
  /** Missing on a server older than transfer requests. */
  transfer_requests?: { waiting_count: number } | null;
  owners?: { waiting_count: number } | null;
  /** Null for a step that is not this user's. */
  payroll?: Record<PayrollStep, number | null> | null;
  payments: { draft_count: number; customers_receivable: string; suppliers_payable: string } | null;
}

export interface DashboardInvoice {
  id: string;
  no: string;
  date: string;
  kind: "sale" | "purchase";
  partyName: string;
  status: ApiInvoice["status"];
  total: number;
}

export interface InvoiceFigures {
  posted: number;
  unpaid: number;
  drafts: number;
  /** Past their due date with something to pay. */
  overdue: number;
}

export interface DashboardData {
  sales: InvoiceFigures | null;
  purchases: InvoiceFigures | null;
  inventory: { items: number; low: number; out: number } | null;
  stockDrafts: number | null;
  /** Transfer requests that wait for this user. */
  transfersWaiting: number | null;
  /** Documents of the owners that wait for this user. */
  ownersWaiting: number;
  /** Salaries and advances that wait for this user, by step. */
  payrollWaiting: [PayrollStep, number][];
  payments: { receivable: number; payable: number; drafts: number } | null;
  /** The newest invoices of the kinds the user reads, any status. */
  latest: DashboardInvoice[];
}

export const NO_DASHBOARD: DashboardData = { sales: null, purchases: null, inventory: null, stockDrafts: null, transfersWaiting: null, ownersWaiting: 0, payrollWaiting: [], payments: null, latest: [] };

const figures = (s: ApiInvoices | null): InvoiceFigures | null =>
  s && { posted: Number(s.posted_total), unpaid: Number(s.unpaid_total), drafts: s.draft_count, overdue: s.overdue_count ?? 0 };

const row = (kind: DashboardInvoice["kind"]) => (i: ApiInvoice): DashboardInvoice => ({
  id: i.id,
  no: i.number,
  date: i.date,
  kind,
  partyName: i.partner_name,
  status: i.status,
  total: Number(i.total_amount),
});

/** Sales and purchases in one list, newest first. */
function merged(d: ApiDashboard): DashboardInvoice[] {
  return [...(d.sales?.latest ?? []).map(row("sale")), ...(d.purchases?.latest ?? []).map(row("purchase"))].sort((a, b) => b.date.localeCompare(a.date));
}

/** The dashboard of the signed-in user. The server decides which sections it has; nothing is computed from samples. */
export async function loadDashboard(access: string): Promise<DashboardData> {
  const d = await apiRequest<ApiDashboard>("/dashboard/", access);
  return {
    sales: figures(d.sales),
    purchases: figures(d.purchases),
    inventory: d.inventory && { items: d.inventory.items, low: d.inventory.low_stock_count, out: d.inventory.out_of_stock_count },
    payments: d.payments && { receivable: Number(d.payments.customers_receivable), payable: Number(d.payments.suppliers_payable), drafts: d.payments.draft_count },
    stockDrafts: d.stock_transactions && d.stock_transactions.draft_count,
    transfersWaiting: d.transfer_requests?.waiting_count ?? null,
    ownersWaiting: d.owners?.waiting_count ?? 0,
    payrollWaiting: PAYROLL_STEPS.map((step): [PayrollStep, number] => [step, d.payroll?.[step] ?? 0]).filter(([, n]) => n > 0),
    latest: merged(d),
  };
}
