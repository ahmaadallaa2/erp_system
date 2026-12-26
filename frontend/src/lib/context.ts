import { api } from "./api";

/** The names of the user's company and branch (GET /api/auth/context/). */
export interface Context {
  company: { id: string; name: string; vat_registered?: boolean; vat_rate?: string } | null;
  branch: { id: string; name: string } | null;
}

export const NO_CONTEXT: Context = { company: null, branch: null };
export const loadContext = () => api.get<Context>("/auth/context/");
