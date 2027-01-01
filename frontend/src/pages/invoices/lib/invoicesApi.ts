import { apiRequest } from "../../../lib/api";
import { apiPage, everyPage, queryString } from "../../../lib/paged";
import type { SortState } from "../../../components/SortHeader";
import type { Invoice, InvoiceStatus, Party } from "./data";
import type { InvoiceKind } from "./kind";

export type InvoiceSortKey = "no" | "date" | "party" | "total";

/** What the list shows: the server searches, filters, sorts and cuts it into pages. */
export interface InvoiceQuery {
  /** A status, or the posted invoices past their due date. */
  tab: "all" | InvoiceStatus | "overdue";
  search: string;
  /** Id of a customer or supplier, or "all". */
  party: string;
  /** Id of a sales rep, or "all". */
  rep: string;
  /** Dates as YYYY-MM-DD, or "" for no limit. */
  from: string;
  to: string;
  sort: SortState<InvoiceSortKey>;
  page: number;
}

/** The words that differ between the two APIs. */
const API = {
  sales: { party: "customer", parties: "customers", date: "date" },
  purchases: { party: "supplier", parties: "suppliers", date: "invoice_date" },
} as const;

interface ApiInvoice {
  id: string;
  invoice_number: string;
  customer_name?: string;
  sales_rep_name?: string | null;
  supplier_name?: string;
  date?: string;
  invoice_date?: string;
  status: InvoiceStatus;
  total_amount: string;
  net_amount: string;
  tax_amount: string;
  amount_paid: string;
  amount_due: string;
  due_date: string | null;
  branch_name: string;
  warehouse_name: string | null;
  notes: string | null;
}

interface ApiSummary {
  draft: { count: number; total: string };
  posted: { count: number; total: string };
  cancelled: { count: number; total: string };
  overdue: { count: number; total: string };
  oldest_draft: { number: string; date: string } | null;
}

/** The figures above the table and the people in the filter. They cover the whole list, whatever is searched. */
export interface InvoiceOverview {
  parties: Party[];
  drafts: number;
  draftTotal: number;
  posted: number;
  postedTotal: number;
  cancelled: number;
  oldestDraft: { no: string; date: string } | null;
}

export interface InvoiceList {
  rows: Invoice[];
  /** Rows of the tab, on all pages. */
  total: number;
  /** Rows of each tab for the search and the customer. */
  counts: { draft: number; posted: number; cancelled: number; overdue: number };
}

export async function loadInvoiceOverview(kind: InvoiceKind, access: string): Promise<InvoiceOverview> {
  const [parties, s] = await Promise.all([
    apiRequest<Party[]>(`/partners/partners/${API[kind].parties}/`, access),
    apiRequest<ApiSummary>(`/${kind}/invoices/summary/`, access),
  ]);
  return {
    parties: parties.map(({ id, name }) => ({ id, name })),
    drafts: s.draft.count,
    draftTotal: Number(s.draft.total),
    posted: s.posted.count,
    postedTotal: Number(s.posted.total),
    cancelled: s.cancelled.count,
    oldestDraft: s.oldest_draft && { no: s.oldest_draft.number, date: s.oldest_draft.date },
  };
}

const COLUMN = { no: "number", date: "date", total: "total" };

function filtersOf(kind: InvoiceKind, query: InvoiceQuery) {
  return { search: query.search.trim(), [API[kind].party]: query.party === "all" ? undefined : query.party, sales_rep: query.rep === "all" ? undefined : query.rep, date_from: query.from, date_to: query.to };
}

/** The filters, the tab and the order of the list, as the API names them. */
function paramsOf(kind: InvoiceKind, query: InvoiceQuery) {
  const { tab, sort } = query;
  return {
    ...filtersOf(kind, query),
    status: tab === "all" || tab === "overdue" ? undefined : tab,
    overdue: tab === "overdue" ? "true" : undefined,
    ordering: (sort.dir === "desc" ? "-" : "") + (sort.key === "party" ? API[kind].party : COLUMN[sort.key]),
  };
}

const rowOf = (kind: InvoiceKind) => (i: ApiInvoice): Invoice => ({
  id: i.id,
  no: i.invoice_number,
  date: i[API[kind].date] ?? "",
  partyName: i.customer_name ?? i.supplier_name ?? "",
  rep: i.sales_rep_name ?? "",
  status: i.status,
  total: i.total_amount,
  net: i.net_amount,
  vat: i.tax_amount,
  paid: i.amount_paid,
  left: i.amount_due,
  due: i.due_date,
  branch: i.branch_name,
  warehouse: i.warehouse_name ?? "",
  notes: i.notes ?? "",
});

/** One page of the list. */
export async function loadInvoiceList(kind: InvoiceKind, access: string, query: InvoiceQuery): Promise<InvoiceList> {
  const [list, summary] = await Promise.all([
    apiPage<ApiInvoice>(`/${kind}/invoices/`, access, paramsOf(kind, query), query.page),
    apiRequest<ApiSummary>(`/${kind}/invoices/summary/` + queryString(filtersOf(kind, query)), access),
  ]);
  return {
    rows: list.results.map(rowOf(kind)),
    total: list.count,
    counts: { draft: summary.draft.count, posted: summary.posted.count, cancelled: summary.cancelled.count, overdue: summary.overdue.count },
  };
}

/** Every invoice the filters leave, for a file. */
export const loadEveryInvoice = async (kind: InvoiceKind, query: InvoiceQuery): Promise<Invoice[]> => (await everyPage<ApiInvoice>(`/${kind}/invoices/`, paramsOf(kind, query))).map(rowOf(kind));

/** Posts a draft. The server checks the rules; a refused post comes back as an error. */
export async function postInvoice(kind: InvoiceKind, id: string, access: string): Promise<void> {
  await apiRequest(`/${kind}/invoices/${id}/post/`, access, { method: "POST" });
}
