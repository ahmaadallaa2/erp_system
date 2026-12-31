import { api } from "./api";

/** The names of the user's company and branch (GET /api/auth/context/). */
export interface Context {
  company: { id: string; name: string; vat_registered?: boolean; vat_rate?: string; /** Sales keep the suggested price. */ lock_prices?: boolean; /** Address of the picture, for an <img>. */ logo?: string | null } | null;
  branch: { id: string; name: string } | null;
}

export const NO_CONTEXT: Context = { company: null, branch: null };
export const loadContext = () => api.get<Context>("/auth/context/");

let logo: Promise<string | null> = Promise.resolve(null);
/** The address of the company's logo. A printed sheet asks for it, and printing waits for the answer with `logoRead`. */
export const readLogo = (): Promise<string | null> => (logo = loadContext().then((context) => context.company?.logo ?? null, () => null));
export const logoRead = (): Promise<string | null> => logo;
