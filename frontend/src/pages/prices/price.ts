export const LEVELS_PATH = "/sales/price-levels/";
export const CHANGES_PATH = "/sales/price-changes/";

/** The price of a product, in one of its units, on a level or for a customer. */
export interface PriceRow {
  id: string;
  product: string;
  product_name: string;
  product_sku: string;
  /** Null: the unit of the product. */
  unit: string | null;
  unit_name: string;
  price: string;
  /** Without a level or an agreement. */
  usual_price: string;
  level?: string;
  level_name?: string;
  customer?: string;
  customer_name?: string;
}

/** The two kinds of price lists: one for each level, and one for each customer. */
export const LISTS = {
  level: { path: "/sales/product-prices/", tab: "prices" },
  customer: { path: "/sales/customer-prices/", tab: "customers" },
} as const;
export type Owner = keyof typeof LISTS;

export interface ChangeRow {
  product: string;
  product_name: string;
  product_sku: string;
  unit_name: string;
  /** Null: there was no price on the level. */
  old_price: string | null;
  new_price: string;
  /** Only in a preview: under the lowest price of the product. */
  under_minimum?: boolean;
}

export interface PriceChange {
  id: string;
  created_at: string;
  created_by_name: string | null;
  level_name: string;
  category_name: string;
  /** Null for a user who is not told who supplies a product. */
  supplier_name: string | null;
  from_sale_price: boolean;
  method: "percent" | "amount";
  value: string;
  rounding: string;
  count: number;
}

export const ROUNDINGS = ["0.01", "0.05", "0.10", "0.25", "0.50", "1.00", "5.00", "10.00"];
