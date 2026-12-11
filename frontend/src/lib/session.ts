/* Session stored by the React login page (LoginPage.tsx via saveSession). */
export interface SessionUser {
  name?: string;
  full_name?: string;
  email?: string;
  role?: string;
  user_type?: string;
  company_id?: string | null;
  /** Empty when the user sees the whole company; set when the user is limited to one branch. */
  branch_id?: string | null;
}

export interface Session {
  access: string;
  refresh?: string;
  user?: SessionUser;
}

const KEY = "wethaq.auth";

export function getSession(): Session | null {
  try {
    const raw = localStorage.getItem(KEY) || sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

export function clearSession(): void {
  try {
    localStorage.removeItem(KEY);
    sessionStorage.removeItem(KEY);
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
