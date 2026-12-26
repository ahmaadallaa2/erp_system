import { apiRequest } from "../../../lib/api";
import { apiPage, queryString } from "../../../lib/paged";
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
  supplier_name?: string;
  date?: string;
  invoice_date?: string;
  status: InvoiceStatus;
  total_amount: string;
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

/** One page of the list. */
export async function loadInvoiceList(kind: InvoiceKind, access: string, query: InvoiceQuery): Promise<InvoiceList> {
  const { party, date } = API[kind];
  const filters = { search: query.search.trim(), [party]: query.party === "all" ? undefined : query.party, date_from: query.from, date_to: query.to };
  const column = { no: "number", date: "date", party, total: "total" }[query.sort.key];
  const [list, summary] = await Promise.all([
    apiPage<ApiInvoice>(
      `/${kind}/invoices/`,
      access,
      { ...filters, status: query.tab === "all" || query.tab === "overdue" ? undefined : query.tab, overdue: query.tab === "overdue" ? "true" : undefined, ordering: (query.sort.dir === "desc" ? "-" : "") + column },
      query.page,
    ),
    apiRequest<ApiSummary>(`/${kind}/invoices/summary/` + queryString(filters), access),
  ]);
  return {
    rows: list.results.map((i) => ({
      id: i.id,
      no: i.invoice_number,
      date: i[date] ?? "",
      partyName: i.customer_name ?? i.supplier_name ?? "",
      status: i.status,
      total: Number(i.total_amount),
    })),
    total: list.count,
    counts: { draft: summary.draft.count, posted: summary.posted.count, cancelled: summary.cancelled.count, overdue: summary.overdue.count },
  };
}

/** Posts a draft. The server checks the rules; a refused post comes back as an error. */
export async function postInvoice(kind: InvoiceKind, id: string, access: string): Promise<void> {
  await apiRequest(`/${kind}/invoices/${id}/post/`, access, { method: "POST" });
}
