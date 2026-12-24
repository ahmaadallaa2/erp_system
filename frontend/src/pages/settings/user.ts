import { api } from "../../lib/api";
import { getSession } from "../../lib/session";

export type UserType = "system_admin" | "company_admin" | "branch_manager" | "employee";

/** The ERP roles (SYSTEM_ROLES in backend/apps/users/roles.py), in the order of the work they belong to. */
export const ROLES = [
  "SalesUser", "SalesManager", "PurchaseUser", "PurchaseManager", "InventoryUser", "InventoryManager",
  "Accountant", "AccountingManager", "Auditor", "BranchManager", "CompanyAdmin", "AIUser", "AIAdmin",
] as const;

/** The role that comes with a type of user: the server always keeps it. */
export const DEFAULT_ROLE: Partial<Record<UserType, string>> = { company_admin: "CompanyAdmin", branch_manager: "BranchManager" };

/** A user as GET /api/auth/users/ sends it. */
export interface AppUser {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  job_title: string | null;
  user_type: UserType;
  company: string | null;
  branch: string | null;
  branch_name: string | null;
  roles: string[];
  is_active: boolean;
  last_login: string | null;
}

/** The users of the company. A system administrator would otherwise get the users of every company. */
export function loadUsers(): Promise<AppUser[]> {
  const company = getSession()?.user?.company_id;
  return api.get<AppUser[]>("/auth/users/" + (company ? "?company=" + company : ""));
}
