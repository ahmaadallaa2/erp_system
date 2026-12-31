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
  is_active: boolean;
}
