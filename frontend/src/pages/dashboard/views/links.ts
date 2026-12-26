import { canOpen } from "../../../lib/access";
import type { Session } from "../../../lib/session";
import type { DashboardFilters } from "../filters";
import type { Month } from "../viewsApi";

/**
 * The lists behind the figures, filtered to the same documents. A list cannot be narrowed to one branch by a user who
 * sees them all, so with a chosen branch there is no link: it would open other figures than those on the card.
 */
export function invoiceLinks(kind: "sales" | "purchases", filters: DashboardFilters, session: Session, period: { start_date: string; end_date: string } | null) {
  const open = !filters.branch && canOpen(session.user, kind);
  const to = (parts: Record<string, string>) => `/${kind}?` + new URLSearchParams({ tab: "posted", ...parts }).toString();
  return {
    month: open ? (m: Month) => to({ from: m.start_date, to: m.end_date }) : undefined,
    party: (id: string) => (open && period ? to({ party: id, from: period.start_date, to: period.end_date }) : undefined),
  };
}

/** The stock of one product, in every warehouse the user sees. */
export function stockLink(session: Session, product: { sku: string | null; name: string }): string | undefined {
  return canOpen(session.user, "inventory") ? "/inventory?" + new URLSearchParams({ q: product.sku || product.name }).toString() : undefined;
}
