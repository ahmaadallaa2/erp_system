import type { Session, SessionUser } from "./session";

/*
 * What the signed-in user may see and do, from the `permissions` the API sends at sign-in (users/roles.py).
 * This only decides what to show. Every endpoint checks again, so a wrong answer here never opens anything.
 */

/** A session saved before the API sent `permissions` allows everything here: the server still refuses. */
export function can(user: SessionUser | undefined, action: string): boolean {
  return !user?.permissions || user.permissions.includes(action);
}

/** The sections of Settings, and the permissions that open each one; one of them is enough. */
export const SETTINGS_NEEDS = {
  users: ["users.user.manage"],
  // Everyone reads the branches of their scope to fill in documents; the page is for whoever runs or reviews the company.
  branches: ["core.branch.edit", "core.company.view"],
  company: ["core.company.view"],
  categories: ["inventory.category.edit", "core.company.view"],
  zatca: ["zatca.unit.manage"],
};

/** The permissions that open each page or sidebar item; one of them is enough. An item not listed is open to all. */
const NEEDS: Record<string, string[]> = {
  traces: ["analytics.trace.view"],
  sales: ["sales.invoice.view"],
  purchases: ["purchases.invoice.view"],
  // Until the backend defines permissions for decisions (docs/decision-api-contract.md).
  decisions: ["purchases.invoice.create"],
  inventory: ["inventory.stock_balance.view"],
  transfers: ["inventory.transfer_request.view"],
  counts: ["inventory.stock_count.view"],
  partners: ["partners.partner.view"],
  reps: ["sales.rep.view", "sales.target.view", "sales.collection.view"],
  profit: ["sales.profit.view"],
  prices: ["sales.price_list.view"],
  products: ["inventory.product.view"],
  serials: ["inventory.stock_balance.view"],
  labels: ["inventory.product.view"],
  stockReports: ["inventory.stock_balance.view"],
  warehouses: ["inventory.warehouse.view"],
  payments: ["accounting.payment.view"],
  accounting: ["accounting.reports.view"],
  journal: ["accounting.journal_entry.view"],
  accounts: ["accounting.account.view"],
  costCenters: ["accounting.cost_center.edit", "accounting.reports.view"],
  einvoices: ["zatca.document.view"],
  import: ["inventory.product.create", "partners.partner.create", "inventory.stock_transaction.create"],
  orders: ["sales.order.view", "purchases.order.view"],
  returns: ["sales.return.view", "purchases.return.view"],
  vat: ["accounting.reports.view"],
  ageing: ["partners.statement.view"],
  expenses: ["accounting.expense.view"],
  closing: ["accounting.period.close"],
  employees: ["payroll.employee.view"],
  advances: ["payroll.advance.view"],
  payroll: ["payroll.run.view"],
  owners: ["owners.owner.view"],
  ownerMoves: ["owners.movement.view"],
  profitSplit: ["owners.distribution.view"],
  activity: ["core.activity.view"],
  settings: Object.values(SETTINGS_NEEDS).flat(),
  system: ["core.system.manage"],
};

export function canOpen(user: SessionUser | undefined, navId: string): boolean {
  return NEEDS[navId]?.some((action) => can(user, action)) ?? true;
}

/** True when the user sees every branch. An auditor does, even with a branch of their own. */
export function seesWholeCompany(session: Session): boolean {
  return session.user?.company_wide ?? !session.user?.branch_id;
}

/** Dictionary key of the scope shown in the top bar. */
export function scopeKey(session: Session): string {
  if (seesWholeCompany(session)) return "branch.all";
  return session.user?.branch_id ? "askpage.scope.own" : "branch.none";
}

/** The pages of someone who runs the system without a company of their own: nothing on them belongs to one. */
const WITHOUT_COMPANY = new Set(["system", "profile"]);

/** True for an account that is not linked to a company: the API refuses every page of a company. */
export function hasNoCompany(session: Session): boolean {
  return session.user?.company_id === null;
}

/** Whether the page can work for this account: all of them with a company, a few without. */
export const worksWithoutCompany = (page: string): boolean => WITHOUT_COMPANY.has(page);

export const runsSystem = (user: SessionUser | undefined): boolean => !!user?.permissions && canOpen(user, "system");
