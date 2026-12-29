import { useMemo, useSyncExternalStore } from "react";

/* Session stored by the React login page (LoginPage.tsx via saveSession). */
export interface SessionUser {
  id?: string;
  name?: string;
  full_name?: string;
  email?: string;
  phone?: string | null;
  job_title?: string | null;
  /** The role the API sends: company_admin, branch_manager, ... */
  user_type?: string;
  company_id?: string | null;
  branch_id?: string | null;
  /** True when the user sees every branch, even with a branch of their own (an auditor, for example). */
  company_wide?: boolean;
  /** ERP roles, for example SalesUser. */
  roles?: string[];
  /** The currency of the user's company, for example "SAR". Null without a company. */
  currency?: string | null;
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
export function isExpired(token: string): boolean {
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  try {
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, "="))) as { exp?: unknown };
    return typeof payload.exp === "number" && payload.exp * 1000 <= Date.now();
  } catch {
    return false;
  }
}

function read(): string | null {
  try {
    return localStorage.getItem(KEY) || sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** The saved session. One whose access token has expired still counts while its refresh token can renew it (lib/api.ts). */
export function getSession(): Session | null {
  try {
    const raw = read();
    if (!raw) return null;
    const session = JSON.parse(raw) as Partial<Session> | null;
    if (!session || typeof session.access !== "string" || !session.access) return null;
    if (isExpired(session.access) && (!session.refresh || isExpired(session.refresh))) {
      clearSession();
      return null;
    }
    return session as Session;
  } catch {
    return null;
  }
}

const DEFAULT_CURRENCY = "SAR";
let currency = getSession()?.user?.currency ?? DEFAULT_CURRENCY;
/** The code beside the amounts. Kept here, because a page asks for it with every amount it draws. */
export const currencyCode = (): string => currency;
/** ZATCA, and what it asks about products and customers, is for companies in Saudi Arabia (ADR-0020). */
export const inSaudi = (): boolean => currency === "SAR";

const listeners = new Set<() => void>();
const notify = () => {
  currency = getSession()?.user?.currency ?? currency;
  listeners.forEach((l) => l());
};

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", notify); // signed in or out in another tab; it runs once, however often it is added
  return () => {
    listeners.delete(listener);
  };
}

/** What a page depends on: who is signed in and what they may do. Not the token: renewing it must not reload a page. */
function userSnapshot(): string {
  const session = getSession();
  return session ? JSON.stringify(session.user ?? {}) : "";
}

/** The session for rendering. It changes when the user or the permissions change, not when the token is renewed. */
export function useSession(): Session | null {
  const user = useSyncExternalStore(subscribe, userSnapshot);
  return useMemo(() => (user ? getSession() : null), [user]);
}

/** Replaces part of the saved session, where it is kept: a renewed token, or fresh permissions from the server. */
export function updateSession(change: Partial<Session>): void {
  try {
    const store = localStorage.getItem(KEY) ? localStorage : sessionStorage;
    const raw = store.getItem(KEY);
    if (!raw) return;
    store.setItem(KEY, JSON.stringify({ ...(JSON.parse(raw) as Session), ...change }));
  } catch {
    /* storage unavailable */
  }
  notify();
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
  // Not during a render that is only reading the session.
  queueMicrotask(notify);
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
  notify();
}
