import { useCallback, useEffect, useRef, useState } from "react";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { loadContext } from "../../lib/context";
import { inputText } from "../../lib/decimal";
import { queryString } from "../../lib/paged";
import { refList, type PriceLevel } from "../../lib/refData";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import type { Product } from "../../pages/products/product";
import type { Line } from "./lines";

/** What a sale starts with, for one unit of a product. */
export interface Suggested {
  /** Null: the unit of the product. */
  unit: string | null;
  price: string;
  source: "customer" | "level" | "product";
  /** The lowest price that not everyone may go under. */
  minimum: string | null;
}

const priceText = (price: string) => (Number(price) ? inputText(price) : "");

const NO_LEVELS: PriceLevel[] = [];

/** The price levels of the company. Empty for a company without them. */
export function usePriceLevels(session: Session): PriceLevel[] {
  const reads = can(session.user, "sales.price_list.view");
  return useRemote<PriceLevel[]>(useCallback(() => (reads ? refList("priceLevels") : Promise.resolve(NO_LEVELS)), [reads]), NO_LEVELS).data;
}

/** Whether this user sells at the suggested price: the company locks its prices, and they may not change one. */
export function usePricesFixed(session: Session): boolean {
  const locked = useRemote<boolean>(useCallback(async () => (await loadContext()).company?.lock_prices ?? false, []), false).data;
  return locked && !can(session.user, "sales.price.edit");
}

/**
 * The products of the lines: their other units, and their cost for whoever may see it. A line of a saved document has
 * only the name, so its product is read once. Without an answer the line stays as it is.
 */
export function useProducts(session: Session, lines: Line[], wanted: boolean): { products: ReadonlyMap<string, Product>; keep: (p: Product) => void } {
  const reads = wanted && can(session.user, "inventory.product.view");
  const [products, setProducts] = useState<ReadonlyMap<string, Product>>(new Map());
  const asked = useRef(new Set<string>());
  const keep = useCallback((p: Product) => {
    asked.current.add(p.id);
    setProducts((now) => new Map(now).set(p.id, p));
  }, []);
  const ids = reads ? lines.flatMap((l) => (l.product ? [l.product.id] : [])).join() : "";
  useEffect(() => {
    for (const id of ids.split(",")) {
      if (!id || asked.current.has(id)) continue;
      asked.current.add(id);
      api.get<Product>(`/inventory/products/${id}/`).then(keep, () => asked.current.delete(id));
    }
  }, [ids, keep]);
  return { products, keep };
}

/**
 * The price each line of a sale starts with, for its customer. A price somebody typed stays; one that was suggested
 * follows the customer and the unit. `sale` is undefined for a document that is not a sale.
 */
export function useSuggestions(lines: Line[], sale: { customer: string | null } | undefined, setPrice: (key: string, price: string) => void): (line: Line) => Suggested | undefined {
  const [found, setFound] = useState<ReadonlyMap<string, Suggested[]>>(new Map());
  const asked = useRef(new Set<string>());
  // The price each row was given by the last suggestion, to know whether somebody has typed another one since.
  const given = useRef(new Map<string, string>());
  const customer = sale?.customer ?? "";
  const missing = sale ? [...new Set(lines.flatMap((l) => (l.product ? [l.product.id] : [])))].filter((id) => !asked.current.has(customer + id)).join() : "";
  useEffect(() => {
    if (!missing) return;
    const ids = missing.split(",");
    ids.forEach((id) => asked.current.add(customer + id));
    api.get<{ product: string; units: Suggested[] }[]>("/sales/prices/" + queryString({ customer: customer || undefined, products: missing })).then(
      (rows) => setFound((now) => new Map([...now, ...rows.map((r) => [customer + r.product, r.units] as const)])),
      () => ids.forEach((id) => asked.current.delete(customer + id))
    );
  }, [missing, customer]);

  const of = (line: Line) => (sale && line.product ? found.get(customer + line.product.id)?.find((s) => s.unit === (line.unit?.id ?? null)) : undefined);
  useEffect(() => {
    if (!sale) return;
    for (const line of lines) {
      const suggested = of(line);
      if (!suggested) continue;
      const where = `${customer} ${line.product?.id} ${line.unit?.id ?? ""}`;
      const last = given.current.get(line.key);
      const price = priceText(suggested.price);
      if (last === where + "=" + price) continue;
      const before = last?.slice(last.indexOf("=") + 1);
      given.current.set(line.key, where + "=" + price);
      // A saved line that was not suggested here keeps its price. A new one was filled in from its product.
      const mine = before === undefined ? line.key.startsWith("new-") : line.price === before;
      if (mine && line.price !== price && price) setPrice(line.key, price);
    }
  });
  return of;
}
