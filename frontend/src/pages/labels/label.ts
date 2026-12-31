import { toCents } from "../../lib/decimal";
import type { Product } from "../products/product";

/** What a label can say, from top to bottom. */
export const PARTS = ["company", "name", "code", "barcode", "digits", "price"] as const;
export type Part = (typeof PARTS)[number];

/** Millimetres. The usual sizes of label rolls. */
export const SIZES = ["38x25", "50x25", "50x30", "58x40", "100x50"] as const;
export const LIMITS = { width: [20, 200], height: [10, 200] } as const;
export const MAX_COPIES = 500;
/** More labels than this in one print would stop the browser. */
export const MAX_LABELS = 2000;

export interface Options {
  parts: Part[];
  width: number;
  height: number;
  /** One label on each page of a roll, or as many as fit on A4. */
  paper: "roll" | "a4";
  withVat: boolean;
}
export const USUAL: Options = { parts: ["name", "barcode", "digits", "price"], width: 50, height: 30, paper: "roll", withVat: true };

const inside = (n: unknown, [least, most]: readonly [number, number]) => typeof n === "number" && n >= least && n <= most;

/** The options of the last time, when they still make sense. */
export function readOptions(text: string | null): Options {
  try {
    const o = JSON.parse(text ?? "") as Options;
    const parts = PARTS.filter((p) => o.parts.includes(p));
    return inside(o.width, LIMITS.width) && inside(o.height, LIMITS.height) && parts.length ? { parts, width: o.width, height: o.height, paper: o.paper === "a4" ? "a4" : "roll", withVat: o.withVat !== false } : USUAL;
  } catch {
    return USUAL;
  }
}

export interface Goods {
  name: string;
  sku: string;
  unit: string;
  /** Its own barcode, or its code when it has none. */
  code: string;
  /** The code is not of this unit, so a scanner sells one of the product's own unit. */
  borrowed: boolean;
  /** Another unit than that of the product: the label says it beside the price. */
  other: boolean;
  /** In cents, before VAT. */
  price: bigint;
}

/** What the label of a product says, or of another unit of it. */
export function goodsOf(product: Product, unit: string): Goods {
  const other = product.units.find((u) => u.id === unit);
  const base = { name: product.name, sku: product.sku };
  if (!other) return { ...base, unit: product.unit_name, code: product.barcode || product.sku, borrowed: false, other: false, price: toCents(product.sale_price) };
  const price = other.sale_price === null ? (toCents(product.sale_price) * toCents(other.factor) + 50n) / 100n : toCents(other.sale_price);
  return { ...base, unit: other.unit_name, code: other.barcode || product.barcode || product.sku, borrowed: !other.barcode, other: true, price };
}

/** The price a buyer pays. `rate` in percent. */
export const withVat = (cents: bigint, rate: string): bigint => (cents * (10000n + toCents(rate)) + 5000n) / 10000n;
