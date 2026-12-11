import { API_BASE, LOGIN_URL } from "./config";
import { clearSession } from "./session";

/** A failed API call. The status is kept so a page can tell a dead session from a server error. */
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`API ${status}`);
    this.status = status;
  }
}

/**
 * One call to the backend with the session token (`path` is relative to API_BASE, e.g. "/sales/invoices/").
 * A 401 means the token is no longer valid: the session is cleared and the user is sent to sign in again.
 */
export async function apiRequest<T>(path: string, access: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const hasBody = init.body !== undefined;
  const res = await fetch(API_BASE + path, {
    method: init.method ?? "GET",
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${access}`,
      ...(hasBody ? { "Content-Type": "application/json" } : {}),
    },
    body: hasBody ? JSON.stringify(init.body) : undefined,
  });
  if (res.status === 401) {
    clearSession();
    window.location.replace(LOGIN_URL);
    throw new ApiError(401);
  }
  if (!res.ok) throw new ApiError(res.status);
  return (await res.json()) as T;
}
