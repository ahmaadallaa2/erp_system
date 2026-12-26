import { API_BASE, LOGIN_URL } from "./config";
import { clearSession, getSession, isExpired, updateSession, type Session } from "./session";

/** A failed API call. The status is kept so a page can tell a dead session from a server error. */
export class ApiError extends Error {
  readonly status: number;
  /** The server's own explanation (DRF "detail" or the first validation message), when it sent one. */
  readonly detail: string | null;
  /** The first message of each field of a refused form, for example {"email": "..."}. */
  readonly fields: Record<string, string>;

  constructor(status: number, detail: string | null = null, fields: Record<string, string> = {}) {
    super(`API ${status}`);
    this.status = status;
    this.detail = detail;
    this.fields = fields;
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

const NOT_A_FIELD = new Set(["detail", "non_field_errors", "__all__"]);

function fieldMessages(body: unknown): Record<string, string> {
  if (!body || typeof body !== "object" || Array.isArray(body)) return {};
  const fields: Record<string, string> = {};
  for (const [name, value] of Object.entries(body)) {
    const m = NOT_A_FIELD.has(name) ? null : firstMessage(value);
    if (m) fields[name] = m;
  }
  return fields;
}

let renewal: Promise<string | null> | null = null;

/** Exchanges the refresh token for a new access token. Calls that fail together share one exchange. Null: sign in again. */
function renew(session: Session): Promise<string | null> {
  renewal ??= (async () => {
    if (!session.refresh) return null;
    const res = await fetch(API_BASE + "/auth/refresh/", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ refresh: session.refresh }),
    });
    // Only a refusal ends the session: too many attempts or a server that is down does not.
    if (res.status === 401 || res.status === 400) return null;
    if (!res.ok) throw new ApiError(res.status);
    const { access } = (await res.json()) as { access: string };
    updateSession({ access });
    return access;
  })().finally(() => {
    renewal = null;
  });
  return renewal;
}

function signInAgain(): never {
  clearSession();
  window.location.replace(LOGIN_URL);
  throw new ApiError(401);
}

/**
 * One call to the backend with the session token (`path` is relative to API_BASE, e.g. "/sales/invoices/").
 * The token lives an hour. An expired one is renewed once and the call repeated, so nobody loses a half-written
 * invoice; when it cannot be renewed the session is cleared and the user is sent to sign in again.
 */
export async function apiRequest<T>(path: string, access: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  // A file goes as a form, and the browser writes its Content-Type.
  const form = init.body instanceof FormData ? init.body : null;
  const hasBody = init.body !== undefined && !form;
  const send = (token: string) =>
    fetch(API_BASE + path, {
      method: init.method ?? "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        ...(hasBody ? { "Content-Type": "application/json" } : {}),
      },
      body: form ?? (hasBody ? JSON.stringify(init.body) : undefined),
      signal: init.signal,
    });

  const session = getSession();
  // The saved token may be newer than the one the page was opened with.
  let token = session?.access ?? access;
  if (session && isExpired(token)) token = (await renew(session)) ?? signInAgain();
  let res = await send(token);
  if (res.status === 401 && session) {
    const fresh = await renew(session);
    if (fresh) res = await send(fresh);
  }
  if (res.status === 401) signInAgain();
  if (!res.ok) {
    // Only short texts are kept: a server error page (HTML) is not a message for the person.
    const body = (res.headers.get("Content-Type") ?? "").includes("json") ? await res.json().catch(() => null) : null;
    const detail = firstMessage(body);
    throw new ApiError(res.status, detail && detail.length <= 300 ? detail : null, fieldMessages(body));
  }
  if (res.status === 204) return null as T;
  // A file (the XML of an e-invoice) comes as it is.
  return ((res.headers.get("Content-Type") ?? "").includes("json") ? await res.json() : await res.blob()) as T;
}

/** Calls with the token of the signed-in user. */
export const api = {
  get: <T>(path: string) => apiRequest<T>(path, ""),
  post: <T>(path: string, body: unknown = {}) => apiRequest<T>(path, "", { method: "POST", body }),
  put: <T>(path: string, body: unknown) => apiRequest<T>(path, "", { method: "PUT", body }),
  patch: <T>(path: string, body: unknown) => apiRequest<T>(path, "", { method: "PATCH", body }),
  del: (path: string) => apiRequest<null>(path, "", { method: "DELETE" }),
};
