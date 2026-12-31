import { can, canOpen, SETTINGS_NEEDS, worksWithoutCompany } from "../lib/access";
import type { SessionUser } from "../lib/session";

/*
 * The menu, by module: a module opens to show its pages, and a page can be reached from every module that works with
 * it (receipts from Sales, all payments from Accounting). Each link has an address of its own, so the menu always knows
 * which one is open. What a user sees follows their permissions, never the name of their role.
 */

/** Icons of the modules and pages: static SVG inner markup, drawn on a 20 px grid. */
export const ICONS: Record<string, string> = {
  dashboard: '<rect x="3" y="3" width="6.5" height="6.5" rx="1.5"/><rect x="10.5" y="3" width="6.5" height="6.5" rx="1.5"/><rect x="3" y="10.5" width="6.5" height="6.5" rx="1.5"/><rect x="10.5" y="10.5" width="6.5" height="6.5" rx="1.5"/>',
  assistant: '<path d="M10 3l1.4 4.1L15.5 8.5l-4.1 1.4L10 14l-1.4-4.1L4.5 8.5l4.1-1.4L10 3z"/><path d="M15.5 13.5l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z"/>',
  documents: '<path d="M5 3h7l3.5 3.5V17H5z"/><path d="M12 3v3.5h3.5M8 10.5h4.5M8 13.5h3"/>',
  traces: '<path d="M4 5.5h.01M4 10h.01M4 14.5h.01M7 5.5h9M7 10h9M7 14.5h5"/>',
  sales: '<path d="M5 3h10v14l-1.7-1.2L11.7 17 10 15.8 8.3 17l-1.6-1.2L5 17V3z"/><path d="M8 7h4M8 10h4"/>',
  purchases: '<path d="M3 4h2l1.6 8.2a1.5 1.5 0 0 0 1.5 1.3h6a1.5 1.5 0 0 0 1.47-1.2L17 7H5.4"/><circle cx="8.5" cy="16" r="1"/><circle cx="14" cy="16" r="1"/>',
  expenses: '<path d="M3 6.5h14v9H3zM3 9.5h14"/><path d="M6 13h3"/><path d="M6 6.5V4h8v2.5"/>',
  counts: '<rect x="4" y="4" width="12" height="13" rx="1.5"/><path d="M8 4V3h4v1M7 9l1.2 1.2L10.5 8M7 13.5h5.5M12.5 9.5h.5"/>',
  einvoices: '<rect x="3.5" y="3.5" width="5" height="5" rx="1"/><rect x="11.5" y="3.5" width="5" height="5" rx="1"/><rect x="3.5" y="11.5" width="5" height="5" rx="1"/><path d="M11.5 11.5h2v2M16.5 11.5v5h-5v-1.5"/>',
  import: '<path d="M10 3.5v8M6.8 8.6L10 11.8l3.2-3.2"/><path d="M4 13v3.5h12V13"/>',
  orders: '<path d="M5 3.5h7l3 3v10H5z"/><path d="M12 3.5v3h3M7.5 10h5M7.5 13h3"/>',
  returns: '<path d="M7 4L4 7l3 3"/><path d="M4 7h8a4 4 0 0 1 0 8H7"/>',
  vat: '<path d="M6 14L14 6"/><circle cx="7" cy="7" r="1.7"/><circle cx="13" cy="13" r="1.7"/><rect x="3" y="3" width="14" height="14" rx="2"/>',
  ageing: '<circle cx="10" cy="10" r="6.5"/><path d="M10 6.5V10l2.5 1.8"/>',
  closing: '<rect x="4.5" y="9" width="11" height="8" rx="1.5"/><path d="M7 9V6.5a3 3 0 0 1 6 0V9M10 12v2"/>',
  decisions: '<path d="M4 4.5h7M4 8.5h5M4 12.5h3"/><path d="M9.5 13.5l2.3 2.3 4.7-5"/>',
  inventory: '<path d="M3 6.5l7-3.5 7 3.5-7 3.5-7-3.5zM3 6.5V14l7 3.5 7-3.5V6.5M10 10v7.5"/>',
  transfers: '<path d="M3 7h12.5M12.5 4l3 3-3 3M17 13H4.5M7.5 10l-3 3 3 3"/>',
  partners: '<circle cx="7.5" cy="7" r="2.8"/><path d="M2.5 16c.4-2.9 2.4-4.4 5-4.4s4.6 1.5 5 4.4"/><path d="M12.5 4.6a2.6 2.6 0 0 1 0 4.8M14.5 12c1.7.6 2.7 1.9 3 4"/>',
  reps: '<circle cx="7" cy="6.5" r="2.8"/><path d="M2.5 16.5c.4-3.2 2-4.8 4.5-4.8s4.1 1.6 4.5 4.8"/><path d="M13 8.5h4.5M13 11.5h4.5M14.5 14.5h3"/>',
  prices: '<path d="M10.5 3H16a1 1 0 011 1v5.5L9.5 17 3 10.5z"/><circle cx="13.6" cy="6.4" r="1.1"/>',
  serials: '<rect x="3" y="4.5" width="14" height="11" rx="1.5"/><path d="M6 8v4M8.5 8v4M12 8h2M12 12h2M12 10h2"/>',
  labels: '<path d="M3 5v10M5.5 5v10M8.5 5v7M11 5v7M14 5v10M17 5v10"/><path d="M8 15h3.5"/>',
  stockReports: '<path d="M3 7l7-3.5L17 7v9.5H3z"/><path d="M6.5 13.5V11M10 13.5V9M13.5 13.5v-3.5"/>',
  profit: '<path d="M3 15l4.5-5 3.2 3L17 5.5"/><path d="M12.8 5.5H17v4.2"/>',
  owners: '<path d="M10 3a7 7 0 1 0 7 7h-7V3z"/><path d="M12.5 2.8a7 7 0 0 1 4.7 4.7h-4.7V2.8z"/>',
  ownerMoves: '<path d="M6 16V5M3 8l3-3 3 3M14 4v11M11 12l3 3 3-3"/>',
  profitSplit: '<circle cx="10" cy="10" r="7"/><path d="M10 3v7l5 4.9M10 10l-6.4 2.8"/>',
  staff: '<circle cx="10" cy="6.5" r="3"/><path d="M4 17c.5-3.6 2.8-5.4 6-5.4s5.5 1.8 6 5.4"/>',
  employees: '<circle cx="8" cy="6.5" r="2.8"/><path d="M3 16.5c.4-3.2 2.3-4.8 5-4.8 1.3 0 2.4.4 3.3 1"/><path d="M12.5 12.5h4.5M12.5 15h4.5M14 9.5h3"/>',
  advances: '<path d="M3 12.5h3l2.5 1.8h3.2a1.2 1.2 0 0 0 0-2.4H9.5"/><path d="M11.5 12.3l4-1.7a1.2 1.2 0 0 1 1 2.1L11 16.5H6l-3-1"/><circle cx="10" cy="5.8" r="2.8"/>',
  payroll: '<rect x="3.5" y="4" width="13" height="12.5" rx="1.5"/><path d="M3.5 8h13M7 2.8V5M13 2.8V5M7 12.2l2 2 4-4"/>',
  products: '<path d="M10.5 3H16a1 1 0 0 1 1 1v5.5l-7.3 7.3a1 1 0 0 1-1.4 0l-5.1-5.1a1 1 0 0 1 0-1.4L10.5 3z"/><circle cx="13.4" cy="6.6" r="1"/>',
  warehouses: '<path d="M3 17V7.5L10 3l7 4.5V17"/><path d="M6.5 17v-6h7v6M6.5 14h7"/>',
  payments: '<rect x="2.5" y="5" width="15" height="10.5" rx="1.5"/><circle cx="10" cy="10.2" r="2.2"/><path d="M5.2 8v.01M14.8 12.5v.01"/>',
  accounting: '<rect x="4.5" y="2.5" width="11" height="15" rx="1.5"/><path d="M7 6h6M7.5 10h.01M10 10h.01M12.5 10h.01M7.5 13h.01M10 13h.01M12.5 13h.01"/>',
  journal: '<path d="M5 3h9.5a1 1 0 0 1 1 1v12.5a.5.5 0 0 1-.5.5H5.5A1.5 1.5 0 0 1 4 15.5V4a1 1 0 0 1 1-1z"/><path d="M7.5 7h5M7.5 10h5M7.5 13h3"/>',
  costCenters: '<path d="M10 3.5v4M5 16.5v-4h10v4M10 7.5v5"/><circle cx="10" cy="3.5" r="1"/><path d="M3.5 16.5h3M8.5 16.5h3M13.5 16.5h3M10 12.5v4"/>',
  accounts: '<path d="M4 4h4v3H4zM12 8.5h4v3h-4zM12 14h4v3h-4z"/><path d="M6 7v8.5h6M6 10h6"/>',
  reports: '<path d="M3.5 3v13.5H17"/><path d="M7 13.5V10M10.5 13.5V6.5M14 13.5V8.5"/>',
  activity: '<path d="M3 10h3l2-5.5 4 11 2-5.5h3"/>',
  system: '<rect x="3" y="3.5" width="14" height="5.5" rx="1.5"/><rect x="3" y="11" width="14" height="5.5" rx="1.5"/><path d="M6 6.2h.01M6 13.7h.01M9 6.2h5M9 13.7h5"/>',
  settings: '<path d="M3 6h8M15 6h2M3 14h2M9 14h8"/><circle cx="13" cy="6" r="2"/><circle cx="7" cy="14" r="2"/>',
};

export interface NavLeaf {
  labelKey: string;
  href: string;
  /** Page id: opens it (lib/access.ts) and matches the `active` of the page. */
  page: string;
  /** Other permissions the link needs. Every one of them, or one of each inner list. */
  needs?: (string | string[])[];
  /** Addresses under other paths that belong to this link. */
  also?: string;
}

export interface NavModule {
  id: string;
  labelKey: string;
  items: NavLeaf[];
}

const SALES = "sales.invoice.view";
const PURCHASES = "purchases.invoice.view";
const BOOKS = "accounting.account.view";

const MODULES: NavModule[] = [
  { id: "dashboard", labelKey: "nav.dashboard", items: [{ labelKey: "nav.dashboard", href: "/", page: "dashboard" }] },
  {
    id: "assistant",
    labelKey: "nav.assistant",
    items: [
      { labelKey: "nav.assistant", href: "/ask", page: "assistant" },
      { labelKey: "nav.documents", href: "/ask/documents", page: "documents" },
      { labelKey: "nav.traces", href: "/ask/log", page: "traces" },
    ],
  },
  {
    id: "sales",
    labelKey: "nav.sales",
    items: [
      { labelKey: "nav.l.salesInvoices", href: "/sales", page: "sales" },
      { labelKey: "nav.orders.sales", href: "/orders?kind=sales", page: "orders", needs: ["sales.order.view"] },
      { labelKey: "nav.returns.sales", href: "/returns?kind=sales", page: "returns", needs: ["sales.return.view"] },
      { labelKey: "nav.einvoices", href: "/e-invoices", page: "einvoices" },
      { labelKey: "partners.tab.customers", href: "/partners?tab=customers", page: "partners", needs: [SALES] },
      { labelKey: "nav.l.receipts", href: "/payments?type=inbound", page: "payments", needs: [SALES] },
      { labelKey: "nav.reps", href: "/reps", page: "reps" },
      { labelKey: "nav.prices", href: "/prices", page: "prices" },
      { labelKey: "nav.profit", href: "/profit", page: "profit" },
    ],
  },
  {
    id: "purchases",
    labelKey: "nav.purchases",
    items: [
      { labelKey: "nav.l.purchaseInvoices", href: "/purchases", page: "purchases" },
      { labelKey: "nav.orders.purchases", href: "/orders?kind=purchases", page: "orders", needs: ["purchases.order.view"] },
      { labelKey: "nav.returns.purchases", href: "/returns?kind=purchases", page: "returns", needs: ["purchases.return.view"] },
      { labelKey: "nav.decisions", href: "/decisions", page: "decisions" },
      { labelKey: "partners.tab.suppliers", href: "/partners?tab=suppliers", page: "partners", needs: [PURCHASES] },
      { labelKey: "nav.l.payouts", href: "/payments?type=outbound", page: "payments", needs: [PURCHASES] },
    ],
  },
  {
    id: "inventory",
    labelKey: "nav.inventory",
    items: [
      { labelKey: "nav.l.balances", href: "/inventory", page: "inventory" },
      { labelKey: "inv.tab.moves", href: "/inventory?tab=moves", page: "inventory", needs: ["inventory.stock_transaction.view"], also: "/inventory/transactions" },
      { labelKey: "nav.transfers", href: "/transfers", page: "transfers" },
      { labelKey: "nav.counts", href: "/stock-counts", page: "counts" },
      { labelKey: "nav.serials", href: "/serials", page: "serials" },
      { labelKey: "nav.stockReports", href: "/stock-reports", page: "stockReports" },
      { labelKey: "nav.products", href: "/products", page: "products" },
      { labelKey: "products.tab.units", href: "/products?tab=units", page: "products" },
      { labelKey: "nav.labels", href: "/labels", page: "labels" },
      { labelKey: "nav.warehouses", href: "/warehouses", page: "warehouses" },
      { labelKey: "nav.import", href: "/import", page: "import" },
    ],
  },
  {
    id: "accounting",
    labelKey: "nav.accounting",
    items: [
      { labelKey: "nav.payments", href: "/payments", page: "payments", needs: [BOOKS] },
      { labelKey: "nav.expenses", href: "/expenses", page: "expenses" },
      { labelKey: "nav.journal", href: "/journal", page: "journal" },
      { labelKey: "nav.accounts", href: "/accounts", page: "accounts" },
      { labelKey: "nav.costCenters", href: "/cost-centers", page: "costCenters" },
      { labelKey: "nav.partners", href: "/partners", page: "partners", needs: [BOOKS] },
      { labelKey: "nav.closing", href: "/closing", page: "closing" },
    ],
  },
  {
    id: "staff",
    labelKey: "nav.staff",
    items: [
      { labelKey: "nav.payroll", href: "/payroll", page: "payroll" },
      { labelKey: "nav.advances", href: "/advances", page: "advances" },
      { labelKey: "nav.employees", href: "/employees", page: "employees" },
    ],
  },
  {
    id: "owners",
    labelKey: "nav.owners",
    items: [
      { labelKey: "nav.owners.all", href: "/owners", page: "owners" },
      { labelKey: "nav.owners.moves", href: "/owners/movements", page: "ownerMoves" },
      { labelKey: "nav.owners.profits", href: "/owners/distributions", page: "profitSplit" },
    ],
  },
  {
    id: "reports",
    labelKey: "nav.reports",
    items: [
      { labelKey: "acc.tab.trial", href: "/accounting", page: "accounting" },
      { labelKey: "acc.tab.income", href: "/accounting?report=income", page: "accounting" },
      { labelKey: "acc.tab.balance", href: "/accounting?report=balance", page: "accounting" },
      { labelKey: "acc.tab.ledger", href: "/accounting?report=ledger", page: "accounting" },
      { labelKey: "nav.vat", href: "/vat", page: "vat" },
      { labelKey: "nav.ageing", href: "/ageing", page: "ageing" },
      { labelKey: "nav.profit", href: "/profit", page: "profit" },
    ],
  },
  {
    id: "settings",
    labelKey: "nav.settings",
    items: [
      ...(["users", "branches", "company", "categories", "zatca"] as const).map((id) => ({ labelKey: "settings.tab." + id, href: "/settings/" + id, page: "settings", needs: [SETTINGS_NEEDS[id]] })),
      { labelKey: "nav.activity", href: "/activity", page: "activity" },
    ],
  },
  { id: "system", labelKey: "nav.system", items: [{ labelKey: "nav.system", href: "/system", page: "system" }] },
];

/** The modules and links this user may open. A module without links is not shown. */
export function modulesFor(user: SessionUser | undefined): NavModule[] {
  const allowed = (l: NavLeaf) => (user?.company_id !== null || worksWithoutCompany(l.page)) && canOpen(user, l.page) && (l.needs ?? []).every((need) => (typeof need === "string" ? can(user, need) : need.some((one) => can(user, one))));
  return MODULES.map((m) => ({ ...m, items: m.items.filter(allowed) })).filter((m) => m.items.length > 0);
}

/**
 * The link of the open page. Its parameters are all in the address, and the link with the most of them wins, so
 * /payments?type=inbound is Receipts and /payments is Payments. A record belongs to the list it is in. A page reached
 * without any of its links (every partner, for a sales user) marks the first one.
 */
export function currentLink(modules: NavModule[], page: string, pathname: string, search: string): NavLeaf | undefined {
  const url = new URLSearchParams(search);
  const links = modules.flatMap((m) => m.items).filter((l) => l.page === page);
  let best: NavLeaf | undefined;
  let bestScore = 0;
  for (const link of links) {
    const [path, query] = link.href.split("?");
    const params = [...new URLSearchParams(query)];
    const own = (pathname === path || (path !== "/" && pathname.startsWith(path + "/"))) && params.every(([k, v]) => url.get(k) === v);
    const score = link.also && pathname.startsWith(link.also) ? 100 : own ? 1 + params.length : 0;
    if (score > bestScore) [best, bestScore] = [link, score];
  }
  return best ?? links[0];
}

/** What the menu calls a page, also for someone whose menu does not have it. */
export const pageLabel = (page: string, pathname: string, search: string): string => currentLink(MODULES, page, pathname, search)?.labelKey ?? "nav." + page;
