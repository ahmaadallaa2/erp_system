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
  tax_number: string | null;
  commercial_record: string | null;
  credit_limit: string;
  initial_balance: string;
  /** A customer: what they owe the company. A supplier (or both): what the company owes them. */
  current_balance: string;
  is_active: boolean;
  notes: string | null;
}
