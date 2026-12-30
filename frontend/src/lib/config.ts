/** Where signed-out users are sent. */
export const LOGIN_URL = "/login";

/** Where "Book a demo" on the public page leads: a booking page, a wa.me link or a mailto. Empty: to the end of the page. */
export const DEMO_URL = (import.meta.env.VITE_DEMO_URL as string | undefined) ?? "";

const DEV_API_BASE = "http://localhost:9000/api";

/**
 * Backend API root, from VITE_API_BASE (see .env.example). In development it falls back to the local backend.
 * A production build must set it, and it must be https:// unless it points at this machine: otherwise the login
 * page could send passwords to localhost, or over plain http, from a deployed site.
 */
function resolveApiBase(): string {
  const raw = import.meta.env.VITE_API_BASE as string | undefined;
  if (!import.meta.env.PROD) return raw ?? DEV_API_BASE;
  if (!raw) throw new Error("VITE_API_BASE is not set. Set it to the backend API root when building for production.");
  const url = new URL(raw);
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !local) throw new Error("VITE_API_BASE must use https:// unless it points at localhost.");
  return raw.replace(/\/+$/, "");
}

export const API_BASE: string = resolveApiBase();
