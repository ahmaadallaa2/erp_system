import { apiRequest } from "../../lib/api";
import { apiPage, everyPage } from "../../lib/paged";
import type { SortState } from "../../components/SortHeader";
import type { Balance, MoveType, Movement, Named, Place, StockStatus } from "./inventoryData";

/** The API has one name per product, unit and warehouse, so it is used for both languages. */
const both = (name: string): Named => ({ ar: name, en: name });
/** Shown when a balance points at a product that was deleted and so is missing from the products list. */
const DELETED_PRODUCT: Named = { ar: "منتج محذوف", en: "Deleted product" };

interface ApiBalance {
  id: string;
  product: string;
  warehouse: string;
  quantity: string;
  reorder_point: string | null;
}
interface ApiProduct {
  id: string;
  name: string;
  sku: string;
  unit: string | null;
  average_cost: string | null;
  reorder_point: string | null;
}
interface ApiUnit {
  id: string;
  name: string;
}
interface ApiWarehouse {
  id: string;
  name: string;
}
interface ApiTransaction {
  id: string;
  status: Movement["status"];
  code: string;
  transaction_type: "IN" | "OUT" | "TRANSFER";
  source_warehouse: string | null;
  destination_warehouse: string | null;
  date: string;
  reference: string;
  items: unknown[];
}

export interface InventoryData {
  places: Place[];
  balances: Balance[];
}

export type MoveSort = "no" | "date";

/** What the movements tab shows: the server searches, filters, sorts and cuts it into pages. */
export interface MovesQuery {
  search: string;
  type: MoveType | "all";
  status: Movement["status"] | "all";
  /** Id of a warehouse, or "all". A transfer belongs to both of its warehouses. */
  place: string;
  sort: SortState<MoveSort>;
  page: number;
}

export interface MovesPage {
  rows: Movement[];
  total: number;
}

const MOVE_TYPES: Record<ApiTransaction["transaction_type"], MoveType> = { IN: "in", OUT: "out", TRANSFER: "transfer" };

/** Out of stock at zero or less; low at or under the reorder point (the balance's own when set above zero, else the product's). */
function stockStatus(qty: number, reorder: string | null): StockStatus {
  if (qty <= 0) return "out";
  return reorder !== null && qty <= Number(reorder) ? "low" : "in";
}

/**
 * Balances: one row per product and warehouse, valued at the product's average cost. The API has no branch names, so
 * rows are placed by warehouse.
 */
export async function loadInventory(access: string): Promise<InventoryData> {
  const [balances, products, units, warehouses] = await Promise.all([
    apiRequest<ApiBalance[]>("/inventory/stock-balances/", access),
    apiRequest<ApiProduct[]>("/inventory/products/", access),
    apiRequest<ApiUnit[]>("/inventory/units/", access),
    apiRequest<ApiWarehouse[]>("/inventory/warehouses/", access),
  ]);
  const productById = new Map(products.map((p) => [p.id, p]));
  const unitById = new Map(units.map((u) => [u.id, u]));

  return {
    places: warehouses.map((w) => ({ id: w.id, name: both(w.name) })),
    balances: balances.map((b) => {
      const product = productById.get(b.product);
      const unit = product?.unit ? unitById.get(product.unit) : undefined;
      const qty = Number(b.quantity);
      return {
        id: b.id,
        product: b.product,
        code: product?.sku ?? "",
        name: product ? both(product.name) : DELETED_PRODUCT,
        branch: b.warehouse,
        status: stockStatus(qty, Number(b.reorder_point) > 0 ? b.reorder_point : (product?.reorder_point ?? null)),
        reorder: b.reorder_point ?? "0",
        qty,
        unit: both(unit?.name ?? ""),
        // Integer arithmetic: quantity in hundredths times cost in ten-thousandths, so no float product can round a cent wrong.
        valueCents: product?.average_cost === null ? null : Math.round((Math.round(qty * 100) * Math.round(Number(product?.average_cost ?? 0) * 10000)) / 10000),
      };
    }),
  };
}

export const MOVES_PATH = "/inventory/stock-transactions/";

const movesParams = (query: MovesQuery) => ({
  status: query.status === "all" ? undefined : query.status,
  search: query.search.trim(),
  type: query.type === "all" ? undefined : query.type.toUpperCase(),
  warehouse: query.place === "all" ? undefined : query.place,
  ordering: (query.sort.dir === "desc" ? "-" : "") + (query.sort.key === "no" ? "number" : "date"),
});

function moveOf(t: ApiTransaction): Movement {
  const type = MOVE_TYPES[t.transaction_type];
  return {
    id: t.id,
    status: t.status,
    no: t.code,
    date: t.date,
    type,
    // The warehouse of the movement is always the source; the destination is only used by transfers.
    branch: t.source_warehouse ?? "",
    to: type === "transfer" ? (t.destination_warehouse ?? undefined) : undefined,
    items: t.items.length,
    ref: t.reference || null,
  };
}

/** One page of the stock documents, which only some roles may read. */
export async function loadMoves(access: string, query: MovesQuery): Promise<MovesPage> {
  const list = await apiPage<ApiTransaction>(MOVES_PATH, access, movesParams(query), query.page);
  return { total: list.count, rows: list.results.map(moveOf) };
}

/** Every stock document the filters leave, for a file. */
export const loadEveryMove = async (query: MovesQuery): Promise<Movement[]> => (await everyPage<ApiTransaction>(MOVES_PATH, movesParams(query))).map(moveOf);
