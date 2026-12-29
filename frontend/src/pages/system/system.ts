import { api } from "../../lib/api";
import type { AppUser } from "../settings/user";

/** Those with two decimals, as every amount has. */
export const CURRENCIES = ["SAR", "EGP", "AED", "QAR", "MAD", "EUR", "USD"] as const;
export type Currency = (typeof CURRENCIES)[number];

/** A company as GET /api/system/companies/ sends it. */
export interface SystemCompany {
  id: string;
  name: string;
  tax_number: string | null;
  commercial_record: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  address: string | null;
  currency: Currency;
  /** Something is posted, so the currency stays. */
  currency_fixed: boolean;
  branches: number;
  /** The users who can sign in. */
  users: number;
}

export interface FiscalYear {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  is_closed: boolean;
}

export type NumberKind = "sales" | "purchases" | "receipts" | "payouts";

/** What the next document of a kind is called in one branch. */
export interface NextNumber {
  branch: string;
  branch_name: string;
  kind: NumberKind;
  next: number;
  text: string;
}

export const COMPANIES = "/system/companies/";

/** Those who run the whole system, or with `company` those who run one company. */
export const loadAdmins = (company?: string): Promise<AppUser[]> =>
  api.get<AppUser[]>("/auth/users/?user_type=" + (company ? `company_admin&company=${company}` : "system_admin"));
