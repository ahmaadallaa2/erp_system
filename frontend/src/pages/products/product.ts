export type ProductType = "storable" | "service" | "consumable";
export const PRODUCT_TYPES: ProductType[] = ["storable", "consumable", "service"];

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
  cost_price: string;
  average_cost: string;
  sale_price: string;
  /** The VAT category: standard, zero-rated or exempt. */
  tax_category: string;
  tax_reason: string;
  reorder_point: string;
  is_active: boolean;
}
