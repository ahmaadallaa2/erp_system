import { useCallback, useEffect, useRef, useState } from "react";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { loadContext } from "../../lib/context";
import { decimalText, inputText, toCents } from "../../lib/decimal";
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
  /** Of today. A saved line keeps the one it was written with. */
  factor: string;
  price: string;
  source: "customer" | "level" | "product";
  /** The lowest price that not everyone may go under. */
  minimum: string | null;
}

export const centsText = (cents: bigint): string => inputText(decimalText(cents).replace(/,/g, ""));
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
    for (const part of inParts(ids.split(",").filter((id) => id && !asked.current.has(id)))) {
      part.forEach((id) => asked.current.add(id));
      api.get<Product[]>("/inventory/products/" + queryString({ ids: part.join() })).then(
        (found) => found.forEach(keep),
        () => part.forEach((id) => asked.current.delete(id))
      );
    }
  }, [ids, keep]);
  return { products, keep };
}

/** Ids in one address: a longer one is refused by the server that is in front of the application. */
const AT_ONCE = 40;
const inParts = (ids: string[]): string[][] => Array.from({ length: Math.ceil(ids.length / AT_ONCE) }, (_, i) => ids.slice(i * AT_ONCE, (i + 1) * AT_ONCE));

export interface Suggestions {
  of: (line: Line) => Suggested | undefined;
  /** The price of the row was not typed: it came from the product or from a suggestion. */
  isGiven: (line: Line) => boolean;
  /** The row takes this price by itself. The suggestion for it, once it is known, takes its place. */
  give: (key: string, price: string) => void;
}

/** What a row does with a suggestion: takes it, already has it, or keeps what somebody typed. */
export function follow(price: string, given: string | undefined, suggested: string): "take" | "has" | "keep" {
  if (!suggested) return "keep";
  if (price === suggested) return "has";
  return price === given ? "take" : "keep";
}

/**
 * The price each line of a sale starts with, for its customer. A price somebody typed stays; one that was suggested
 * follows the customer, the product and the unit. `sale` is undefined for a document that is not a sale.
 */
export function useSuggestions(lines: Line[], sale: { customer: string | null } | undefined, fixed: boolean, setPrice: (key: string, price: string) => void): Suggestions {
  const [found, setFound] = useState<ReadonlyMap<string, Suggested[]>>(new Map());
  const asked = useRef(new Set<string>());
  // The price each row was given, to know whether somebody has typed another one since.
  const given = useRef(new Map<string, string>());
  const customer = sale?.customer ?? "";
  const missing = sale ? [...new Set(lines.flatMap((l) => (l.product ? [l.product.id] : [])))].filter((id) => !asked.current.has(customer + id)).join() : "";
  useEffect(() => {
    if (!missing) return;
    for (const ids of inParts(missing.split(","))) {
      ids.forEach((id) => asked.current.add(customer + id));
      api.get<{ product: string; units: Suggested[] }[]>("/sales/prices/" + queryString({ customer: customer || undefined, products: ids.join() })).then(
        (rows) => setFound((now) => new Map([...now, ...rows.map((r) => [customer + r.product, r.units] as const)])),
        // Asked again when the lines or the customer change.
        () => ids.forEach((id) => asked.current.delete(customer + id))
      );
    }
  }, [missing, customer]);

  const of = (line: Line) => {
    const known = sale && line.product ? found.get(customer + line.product.id)?.find((s) => s.unit === (line.unit?.id ?? null)) : undefined;
    const [mine, today] = [toCents(line.unit?.factor ?? "1"), toCents(known?.factor ?? "1")];
    return known && mine !== today && today > 0n ? { ...known, price: centsText((toCents(known.price) * mine + today / 2n) / today) } : known;
  };
  const before = useRef(customer);
  useEffect(() => {
    // With fixed prices nothing that was agreed with one customer stays for another.
    if (before.current !== customer && fixed) for (const line of lines) given.current.set(line.key, line.price);
    before.current = customer;
    for (const line of lines) {
      const suggested = priceText(of(line)?.price ?? "0");
      const next = follow(line.price, given.current.get(line.key), suggested);
      if (next === "keep") continue;
      given.current.set(line.key, suggested);
      if (next === "take") setPrice(line.key, suggested);
    }
  });
  return {
    of,
    isGiven: (line) => given.current.get(line.key) === line.price,
    give: (key, price) => void given.current.set(key, price),
  };
}
