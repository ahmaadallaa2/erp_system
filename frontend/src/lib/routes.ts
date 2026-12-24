import { canOpen } from "./access";
import { getSession } from "./session";

/** Sidebar items that are real pages. Any other item still scrolls to a dashboard section. */
const ROUTES: Record<string, string> = {
  sales: "/sales",
  purchases: "/purchases",
  inventory: "/inventory",
  accounting: "/accounting",
};

export function navRoute(id: string): string | undefined {
  return ROUTES[id];
}

/** Paths a link from the agent may open. Anything else is dropped. */
const APP_PATHS = new Set(["/", "/ask", ...Object.values(ROUTES)]);

/**
 * Agent output is untrusted, so a link it returns only counts when it is a path of this app:
 * no scheme (`javascript:`, `https:`), no `//host`, no backslash tricks. Returns null otherwise.
 */
export function safeInternalPath(href: unknown): string | null {
  if (typeof href !== "string") return null;
  if (!href.startsWith("/") || href.startsWith("//") || href.includes("\\")) return null;
  const path = href.split(/[?#]/)[0];
  return APP_PATHS.has(path) ? href : null;
}

/**
 * The list that shows an invoice, from a reference in the ledger or a stock movement: "SINV-00022" opens Sales
 * searched for that number, "PINV-00004" Purchases, and a reversal ("REV-SINV-00022") the invoice it reverses.
 * A search and not a single invoice: numbers repeat across branches, so there may be more than one match.
 * Not a link for a user whose roles do not open that list.
 * The prefixes are the backend defaults (SalesInvoice / PurchaseInvoice.save); any other reference is not a link.
 */
export function invoiceListHref(ref: string | null | undefined): string | null {
  if (!ref) return null;
  const no = ref.startsWith("REV-") ? ref.slice(4) : ref;
  const q = "?q=" + encodeURIComponent(no);
  const user = getSession()?.user;
  if (no.startsWith("SINV-") && canOpen(user, "sales")) return "/sales" + q;
  if (no.startsWith("PINV-") && canOpen(user, "purchases")) return "/purchases" + q;
  return null;
}

/** The list of draft invoices of one kind, from the dashboard. */
export function draftsHref(kind: "sale" | "purchase", no?: string): string {
  const base = kind === "sale" ? "/sales" : "/purchases";
  return base + "?tab=draft" + (no ? "&q=" + encodeURIComponent(no) : "");
}
