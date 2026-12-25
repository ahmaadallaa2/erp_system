import { NAV_ITEMS } from "../components/nav";
import { canOpen } from "./access";
import { getSession } from "./session";

/** Paths a link from the agent may open. Anything else is dropped. */
const APP_PATHS = new Set(NAV_ITEMS.map((it) => it.href));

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
 * The list that shows a document, from a reference in the ledger or a stock movement: "SINV-00022" opens Sales
 * searched for that number, "PINV-00004" Purchases, "REC-" and "PAY-" Payments, and a reversal ("REV-SINV-00022") the document it reverses.
 * A search and not a single invoice: numbers repeat across branches, so there may be more than one match.
 * Not a link for a user whose roles do not open that list.
 * The prefixes are the backend defaults (SalesInvoice / PurchaseInvoice / Payment.save); any other reference is not a link.
 */
export function documentListHref(ref: string | null | undefined): string | null {
  if (!ref) return null;
  const no = ref.startsWith("REV-") ? ref.slice(4) : ref;
  const q = "?q=" + encodeURIComponent(no);
  const user = getSession()?.user;
  if (no.startsWith("SINV-") && canOpen(user, "sales")) return "/sales" + q;
  if (no.startsWith("PINV-") && canOpen(user, "purchases")) return "/purchases" + q;
  if (/^(REC|PAY)-/.test(no) && canOpen(user, "payments")) return "/payments" + q;
  return null;
}

/** The list of draft invoices of one kind, from the dashboard. */
export function draftsHref(kind: "sale" | "purchase"): string {
  return (kind === "sale" ? "/sales" : "/purchases") + "?tab=draft";
}
