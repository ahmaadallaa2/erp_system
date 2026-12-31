import { apiRequest } from "../../lib/api";
import { canOpen } from "../../lib/access";
import { queryString, type ApiPage } from "../../lib/paged";
import type { SessionUser } from "../../lib/session";
import { seesFigures, type PartnerType } from "../../pages/partners/partner";

/** One line of the quick search. */
export interface Found {
  id: string;
  icon: string;
  label: string;
  hint?: string;
  href: string;
  state?: unknown;
}

const EACH = 5;
interface Named { id: string; name: string; partner_type?: PartnerType; code?: string | null; sku?: string | null }
interface Invoice { id: string; invoice_number: string; customer_name?: string; supplier_name?: string }

/** The records of the company that match, from the search of each list the user may open. A list that fails is counted, not hidden. */
export async function findRecords(user: SessionUser | undefined, text: string): Promise<{ found: Found[]; failed: boolean }> {
  const read = async <T,>(path: string, line: (row: T) => Found) => (await apiRequest<ApiPage<T>>(path + queryString({ search: text, page: 1, page_size: EACH }), "")).results.map(line);
  const invoices = (kind: "sales" | "purchases") =>
    read<Invoice>(`/${kind}/invoices/`, (i) => ({ id: kind + i.id, icon: kind, label: i.invoice_number, hint: i.customer_name ?? i.supplier_name, href: `/${kind}/${i.id}` }));
  const search = "?q=" + encodeURIComponent(text);
  const asked = [
    canOpen(user, "partners") && read<Named>("/partners/partners/", (p) => ({ id: "partner" + p.id, icon: "partners", label: p.name, hint: p.code ?? undefined, href: seesFigures(user, p.partner_type ?? "customer") ? `/partners/${p.id}/statement` : "/partners" + search })),
    canOpen(user, "products") && read<Named>("/inventory/products/", (p) => ({ id: "product" + p.id, icon: "products", label: p.name, hint: p.sku ?? undefined, href: "/products?q=" + encodeURIComponent(p.sku || p.name) })),
    canOpen(user, "sales") && invoices("sales"),
    canOpen(user, "purchases") && invoices("purchases"),
  ].filter((p) => p !== false);
  const replies = await Promise.allSettled(asked);
  return { found: replies.flatMap((r) => (r.status === "fulfilled" ? r.value : [])), failed: replies.some((r) => r.status === "rejected") };
}
