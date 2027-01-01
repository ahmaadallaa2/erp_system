import { api } from "./api";
import { getSession } from "./session";

/*
 * Short lists that many forms choose from. Each is read once per signed-in user and kept until something changes it
 * (`forget`), because a form opens often and these change rarely.
 */
export interface Branch {
  id: string;
  code: string;
  name: string;
  address: string | null;
  phone: string | null;
  is_active: boolean;
}

export interface Warehouse {
  id: string;
  code: string;
  name: string;
  branch: string;
  branch_name: string;
  warehouse_type: "main" | "sub";
  keeper: string | null;
  address: string;
  is_active: boolean;
}

export interface Unit {
  id: string;
  name: string;
  short_name: string;
  is_active: boolean;
}

export interface Category {
  id: string;
  name: string;
  parent: string | null;
  description: string | null;
  is_active: boolean;
}

export interface Account {
  id: string;
  code: string;
  name: string;
  account_type: "asset" | "liability" | "equity" | "income" | "expense";
  normal_balance: "debit" | "credit";
  is_postable: boolean;
  is_active: boolean;
  /** A feature posts to it by itself (VAT, advances, owners): people do not choose it for money. */
  is_system: boolean;
  /** Whoever writes something for this account chooses a cost center. */
  requires_cost_center: boolean;
}

/** A project, a department or a shop whose income and expenses are seen apart. */
export interface CostCenter {
  id: string;
  code: string;
  name: string;
  parent: string | null;
  parent_name: string | null;
  is_active: boolean;
}

/** Who sells to a customer. */
export interface Rep {
  id: string;
  name: string;
  phone: string;
  user: string | null;
  user_name: string | null;
  /** Null: sells for every branch. */
  branch: string | null;
  branch_name: string | null;
  is_active: boolean;
  customer_count: number;
  /** Reps of every branch are changed by whoever sees every branch. */
  can_edit: boolean;
}

/** A price list with a name: wholesale, export. */
export interface PriceLevel {
  id: string;
  name: string;
  is_active: boolean;
  customer_count: number;
  price_count: number;
}

/** A name that the company added: a detail of products, or a category of partners. */
export interface Named {
  id: string;
  name: string;
  is_active: boolean;
  product_count?: number;
  partner_count?: number;
}

interface Lists {
  productDetails: Named[];
  partnerCategories: Named[];
  branches: Branch[];
  warehouses: Warehouse[];
  units: Unit[];
  categories: Category[];
  accounts: Account[];
  costCenters: CostCenter[];
  reps: Rep[];
  priceLevels: PriceLevel[];
}

const PATHS: Record<keyof Lists, string> = {
  productDetails: "/inventory/product-attributes/",
  partnerCategories: "/partners/categories/",
  branches: "/branches/",
  warehouses: "/inventory/warehouses/",
  units: "/inventory/units/",
  categories: "/inventory/categories/",
  accounts: "/accounting/accounts/",
  costCenters: "/accounting/cost-centers/",
  reps: "/sales/reps/",
  priceLevels: "/sales/price-levels/",
};

const kept = new Map<string, Promise<unknown>>();

export function refList<K extends keyof Lists>(name: K): Promise<Lists[K]> {
  const key = (getSession()?.user?.id ?? "") + ":" + name;
  let list = kept.get(key) as Promise<Lists[K]> | undefined;
  if (!list) {
    list = api.get<Lists[K]>(PATHS[name]);
    kept.set(key, list);
    // A failed read is not kept, so the next form tries again.
    list.catch(() => kept.delete(key));
  }
  return list;
}

/** Call after creating, changing or deleting a record of the list. */
export function forget(name: keyof Lists): void {
  for (const key of kept.keys()) if (key.endsWith(":" + name)) kept.delete(key);
}
