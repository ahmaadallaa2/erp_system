import { apiRequest } from "../../../lib/api";

/** One line of an invoice, as the post dialog shows it. */
export interface InvoiceLine {
  id: string;
  /** Product name, or null when the product list could not be read (the dialog then says "product"). */
  product: string | null;
  /** Unit name ("Piece"), or null when the product has none. */
  unit: string | null;
  quantity: number;
  unitCents: number;
  totalCents: number;
}

/** An invoice line as the sales and purchases APIs send it (same shape in both). Amounts are decimal strings. */
interface ApiItem {
  id: string;
  product: string;
  quantity: string;
  unit_price: string;
  line_total: string;
  /** What was typed, when the line is in another unit of the product. */
  entered_unit_name: string | null;
  entered_quantity: string | null;
  entered_price: string | null;
}

interface ApiProduct {
  id: string;
  name: string;
  unit: string | null;
}

interface ApiUnit {
  id: string;
  name: string;
}

type Catalog = Map<string, { name: string; unit: string | null }>;

/** Product and unit names, read once per sign-in: the dialog opens for many invoices in a row. */
let cached: { access: string; catalog: Promise<Catalog> } | null = null;

function catalog(access: string, refresh = false): Promise<Catalog> {
  if (!refresh && cached?.access === access) return cached.catalog;
  const promise = Promise.all([
    apiRequest<ApiProduct[]>("/inventory/products/", access),
    apiRequest<ApiUnit[]>("/inventory/units/", access),
  ]).then(([products, units]) => {
    const unitName = new Map(units.map((u) => [u.id, u.name]));
    return new Map(products.map((p) => [p.id, { name: p.name, unit: p.unit ? unitName.get(p.unit) ?? null : null }]));
  });
  // A failed read is not kept, so the next dialog tries again.
  promise.catch(() => {
    if (cached?.catalog === promise) cached = null;
  });
  cached = { access, catalog: promise };
  return promise;
}

const cents = (v: string) => Math.round(Number(v) * 100);

/**
 * The lines of one invoice (GET /api/{sales|purchases}/invoices/{id}/). The lines are required: if they cannot be
 * read this rejects, and the dialog does not offer to post. The product names are not: without them the lines
 * still show, with a generic label.
 */
export async function loadInvoiceLines(path: "sales" | "purchases", id: string, access: string): Promise<InvoiceLine[]> {
  const [invoice, first] = await Promise.all([
    apiRequest<{ items: ApiItem[] }>(`/${path}/invoices/${id}/`, access),
    catalog(access).catch(() => null),
  ]);
  // A product added or renamed after the catalog was cached is missing from it: read the catalog again, once.
  let names = first;
  if (names && invoice.items.some((i) => !names!.has(i.product))) names = await catalog(access, true).catch(() => first);
  return invoice.items.map((item) => {
    const p = names?.get(item.product);
    return {
      id: item.id,
      product: p?.name ?? null,
      unit: item.entered_unit_name ?? p?.unit ?? null,
      quantity: Number(item.entered_quantity ?? item.quantity),
      unitCents: cents(item.entered_price ?? item.unit_price),
      totalCents: cents(item.line_total),
    };
  });
}
