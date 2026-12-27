import { can, canOpen } from "./access";
import type { SessionUser } from "./session";

/* Where a record of a known kind opens, for the activity log and the notifications. The kinds are those of the server. */
const PAGES: Record<string, [page: string, href: (id: string) => string]> = {
  sales_invoice: ["sales", (id) => `/sales/${id}`],
  purchase_invoice: ["purchases", (id) => `/purchases/${id}`],
  return: ["returns", (id) => `/returns/${id}`],
  order: ["orders", (id) => `/orders/${id}`],
  payment: ["payments", (id) => `/payments/${id}`],
  expense: ["expenses", (id) => `/expenses/${id}`],
  journal_entry: ["journal", (id) => `/journal/${id}`],
  stock_transaction: ["inventory", (id) => `/inventory/transactions/${id}`],
  stock_count: ["counts", (id) => `/stock-counts/${id}`],
  transfer: ["transfers", (id) => `/transfers/${id}`],
  transfer_request: ["transfers", (id) => `/transfers/${id}`],
  partner: ["ageing", (id) => `/partners/${id}/statement`],
  owner: ["owners", (id) => `/owners/${id}`],
  owner_movement: ["ownerMoves", (id) => `/owners/movements/${id}`],
  distribution: ["profitSplit", (id) => `/owners/distributions/${id}`],
  employee: ["employees", (id) => `/employees/${id}`],
  advance: ["advances", (id) => `/advances/${id}`],
  payroll: ["payroll", (id) => `/payroll/${id}`],
};

/** The page of one record; null when its kind has none, or when this user may not open it. */
export function recordHref(user: SessionUser | undefined, kind: string, id: string): string | null {
  const page = PAGES[kind];
  return page && canOpen(user, page[0]) ? page[1](id) : null;
}

export const mayReadActivity = (user: SessionUser | undefined): boolean => !!user?.permissions && can(user, "core.activity.view");
