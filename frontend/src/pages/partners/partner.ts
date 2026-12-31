export type PartnerType = "customer" | "supplier" | "both";
export const PARTNER_TYPES: PartnerType[] = ["customer", "supplier", "both"];

/** A customer or a supplier, as GET /api/partners/partners/ sends it. */
export interface Partner {
  id: string;
  code: string;
  partner_type: PartnerType;
  name: string;
  phone: string | null;
  mobile: string | null;
  email: string | null;
  website: string | null;
  address: string;
  city: string | null;
  street: string;
  building_number: string;
  district: string;
  postal_code: string;
  tax_number: string | null;
  commercial_record: string | null;
  credit_limit: string;
  /** Days a customer has to pay, or the company has to pay a supplier. */
  payment_days: number | null;
  initial_balance: string;
  /** A customer: what they owe the company. A supplier (or both): what the company owes them. */
  current_balance: string;
  is_active: boolean;
  notes: string | null;
  /** The rep that new documents of a customer start with. */
  sales_rep: string | null;
  sales_rep_name: string | null;
  price_level: string | null;
  price_level_name: string | null;
}

/** What a customer owes the company; negative when the company owes them. */
export const owes = (p: Pick<Partner, "partner_type" | "current_balance">): string =>
  p.partner_type === "customer" ? p.current_balance : p.current_balance.startsWith("-") ? p.current_balance.slice(1) : "-" + p.current_balance;
