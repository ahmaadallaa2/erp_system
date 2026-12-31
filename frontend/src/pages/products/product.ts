import type { TrackedOn, Tracking } from "../../components/documents/lots";

export const TRACKINGS: Tracking[] = ["none", "serial", "batch"];
export const TRACKED_ON: TrackedOn[] = ["both", "in", "out"];
export type ProductType = "storable" | "service" | "consumable";
export const PRODUCT_TYPES: ProductType[] = ["storable", "consumable", "service"];

/** Another unit a product is bought or sold in. `factor`: how many of the product's own unit are in it. */
export interface ProductUnit {
  id: string;
  product: string;
  unit: string;
  unit_name: string;
  factor: string;
  barcode: string;
  /** Null: the price of the product times the factor. */
  sale_price: string | null;
  is_active: boolean;
}

/** A product, as GET /api/inventory/products/ sends it. */
export interface Product {
  id: string;
  sku: string;
  name: string;
  /** Address of the picture, for an <img>. */
  image: string | null;
  category: string | null;
  unit: string;
  barcode: string | null;
  product_type: ProductType;
  description: string | null;
  /** Null for a user who may not see cost. */
  cost_price: string | null;
  average_cost: string | null;
  sale_price: string;
  /** For the unit of the product. Null: no limit. */
  minimum_price: string | null;
  unit_name: string;
  units: ProductUnit[];
  /** The VAT category: standard, zero-rated or exempt. */
  tax_category: string;
  tax_reason: string;
  reorder_point: string;
  /** Null: no maximum. */
  maximum_stock: string | null;
  tracking: Tracking;
  tracked_on: TrackedOn;
  part_number: string;
  brand: string;
  origin_country: string;
  size: string;
  color: string;
  main_supplier: string | null;
  main_supplier_name: string | null;
  /** What the company adds to its products: {id of the detail: value}. */
  attributes: Record<string, string>;
  is_active: boolean;
}

/** The details that every company has. A company adds its own to them. */
export const DETAILS = ["part_number", "brand", "origin_country", "size", "color"] as const;
/** The details a list can be filtered by, as GET /api/inventory/products/values/ names them. */
export const FILTERS = ["brand", "size", "color", "origin_country", "main_supplier"] as const;
export type DetailValues = Record<string, { value: string; label: string }[]>;
