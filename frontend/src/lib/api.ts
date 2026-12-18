import { API_BASE, LOGIN_URL } from "./config";
import { clearSession } from "./session";

/** A failed API call. The status is kept so a page can tell a dead session from a server error. */
export class ApiError extends Error {
  readonly status: number;
  /** The server's own explanation (DRF "detail" or the first validation message), when it sent one. */
  readonly detail: string | null;

  constructor(status: number, detail: string | null = null) {
    super(`API ${status}`);
    this.status = status;
    this.detail = detail;
  }
}

/** The first readable message in a DRF error body: {"detail": "..."}, ["..."] or {"field": ["..."]}. */
function firstMessage(body: unknown): string | null {
  if (typeof body === "string") return body.trim() || null;
  if (Array.isArray(body)) {
    for (const item of body) {
      const m = firstMessage(item);
      if (m) return m;
    }
    return null;
  }
  if (body && typeof body === "object") {
    const record = body as Record<string, unknown>;
    if ("detail" in record) return firstMessage(record.detail);
    for (const value of Object.values(record)) {
      const m = firstMessage(value);
      if (m) return m;
    }
  }
  return null;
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
  if (!res.ok) {
    // Only short texts are kept: a server error page (HTML) is not a message for the person.
    const detail = (res.headers.get("Content-Type") ?? "").includes("json") ? firstMessage(await res.json().catch(() => null)) : null;
    throw new ApiError(res.status, detail && detail.length <= 300 ? detail : null);
  }
  return (await res.json()) as T;
}
