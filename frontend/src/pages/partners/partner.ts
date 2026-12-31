import { can } from "../../lib/access";
import type { SessionUser } from "../../lib/session";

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
  /** Null for a supplier, when the user does not read purchases. */
  current_balance: string | null;
  is_active: boolean;
  notes: string | null;
}

/** What a customer owes the company; negative when the company owes them. Undefined when the user may not know. */
export function owes(p: Pick<Partner, "partner_type" | "current_balance">): string | undefined {
  const balance = p.current_balance;
  if (balance === null) return undefined;
  return p.partner_type === "customer" ? balance : balance.startsWith("-") ? balance.slice(1) : "-" + balance;
}

/** What a customer owes is for whoever sells; what the company owes a supplier is for whoever reads purchases. */
export const seesFigures = (user: SessionUser | undefined, type: PartnerType): boolean => can(user, "partners.statement.view") && (type !== "supplier" || can(user, "purchases.invoice.view"));
