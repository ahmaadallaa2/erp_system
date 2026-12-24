import { apiRequest } from "../../lib/api";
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
  average_cost: string;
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
  code: string;
  transaction_type: "IN" | "OUT" | "TRANSFER";
  source_warehouse: string | null;
  destination_warehouse: string | null;
  date: string;
  status: "draft" | "posted" | "cancelled";
  reference: string;
  items: unknown[];
}

export interface InventoryData {
  places: Place[];
  balances: Balance[];
  moves: Movement[];
}

const MOVE_TYPES: Record<ApiTransaction["transaction_type"], MoveType> = { IN: "in", OUT: "out", TRANSFER: "transfer" };

/** Out of stock at zero or less; low at or under the reorder point (the balance's own when set above zero, else the product's). */
function stockStatus(qty: number, reorder: string | null): StockStatus {
  if (qty <= 0) return "out";
  return reorder !== null && qty <= Number(reorder) ? "low" : "in";
}

/**
 * Balances (one row per product and warehouse, valued at the product's average cost) and the posted stock
 * movements, which only some roles may read. The API has no branch names, so rows are placed by warehouse.
 */
export async function loadInventory(access: string, withMoves: boolean): Promise<InventoryData> {
  const [balances, products, units, warehouses, transactions] = await Promise.all([
    apiRequest<ApiBalance[]>("/inventory/stock-balances/", access),
    apiRequest<ApiProduct[]>("/inventory/products/", access),
    apiRequest<ApiUnit[]>("/inventory/units/", access),
    apiRequest<ApiWarehouse[]>("/inventory/warehouses/", access),
    withMoves ? apiRequest<ApiTransaction[]>("/inventory/stock-transactions/", access) : [],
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
        qty,
        unit: both(unit?.name ?? ""),
        // Integer arithmetic: quantity in hundredths times cost in ten-thousandths, so no float product can round a cent wrong.
        valueCents: Math.round((Math.round(qty * 100) * Math.round(Number(product?.average_cost ?? 0) * 10000)) / 10000),
      };
    }),
    moves: transactions
      .filter((t) => t.status === "posted")
      .map((t) => {
        const type = MOVE_TYPES[t.transaction_type];
        return {
          no: t.code,
          date: t.date,
          type,
          // The warehouse of the movement is always the source; the destination is only used by transfers.
          branch: t.source_warehouse ?? "",
          to: type === "transfer" ? (t.destination_warehouse ?? undefined) : undefined,
          items: t.items.length,
          ref: t.reference || null,
        };
      }),
  };
}
