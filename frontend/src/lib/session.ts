/* Session stored by the React login page (LoginPage.tsx via saveSession). */
export interface SessionUser {
  name?: string;
  full_name?: string;
  email?: string;
  /** The role the API sends: company_admin, branch_manager, ... */
  user_type?: string;
  company_id?: string | null;
  branch_id?: string | null;
  /** True when the user sees every branch, even with a branch of their own (an auditor, for example). */
  company_wide?: boolean;
  /** ERP roles, for example SalesUser. */
  roles?: string[];
  /** What the user may do, for example "sales.invoice.post" (see lib/access.ts). */
  permissions?: string[];
}

export interface Session {
  access: string;
  refresh?: string;
  user?: SessionUser;
}

const KEY = "wethaq.auth";
/** Ask Wethaq keeps the conversation per user in sessionStorage under this prefix (AskWethaqPage). */
const ASK_PREFIX = "wethaq.ask.turns:";

/**
 * True when the token is a JWT whose `exp` has passed. The signature is not checked (the server does that);
 * this only stops the app from showing pages with a token that is certainly dead. A value that is not a JWT
 * (the local demo token) cannot be judged, so it counts as alive.
 */
function isExpired(access: string): boolean {
  const parts = access.split(".");
  if (parts.length !== 3) return false;
  try {
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, "="))) as { exp?: unknown };
    return typeof payload.exp === "number" && payload.exp * 1000 <= Date.now();
  } catch {
    return false;
  }
}

export function getSession(): Session | null {
  try {
    const raw = localStorage.getItem(KEY) || sessionStorage.getItem(KEY);
    if (!raw) return null;
    const session = JSON.parse(raw) as Partial<Session> | null;
    if (!session || typeof session.access !== "string" || !session.access) return null;
    if (isExpired(session.access)) {
      clearSession();
      return null;
    }
    return session as Session;
  } catch {
    return null;
  }
}

/** Sign out: removes the session and anything kept for the signed-in user (the Ask Wethaq conversation). */
export function clearSession(): void {
  try {
    localStorage.removeItem(KEY);
    sessionStorage.removeItem(KEY);
    for (const store of [sessionStorage, localStorage]) {
      for (const key of Object.keys(store)) if (key.startsWith(ASK_PREFIX)) store.removeItem(key);
    }
  } catch {
    /* storage unavailable */
  }
}

/** Saves the session after sign-in. "Remember me" keeps it across browser restarts (localStorage); otherwise it lasts for the tab (sessionStorage). */
export function saveSession(session: Session, remember: boolean): void {
  try {
    localStorage.removeItem(KEY);
    sessionStorage.removeItem(KEY);
    (remember ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(session));
  } catch {
    /* storage unavailable */
  }
}
