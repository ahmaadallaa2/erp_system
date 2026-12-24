import { API_BASE } from "./config";
import type { Session } from "./session";

/** Why a sign-in failed: wrong details, too many attempts, or the server could not be reached. */
export type LoginFailure = "credentials" | "throttled" | "network";

export class LoginError extends Error {
  constructor(public reason: LoginFailure) {
    super(reason);
  }
}

/** POST /api/auth/login/ with email and password. Resolves to the session ({access, refresh, user}). */
export async function login(email: string, password: string): Promise<Session> {
  let res: Response;
  try {
    res = await fetch(API_BASE + "/auth/login/", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ email, password }),
    });
  } catch {
    throw new LoginError("network");
  }
  if (res.status === 429) throw new LoginError("throttled");
  if (res.status === 400 || res.status === 401) throw new LoginError("credentials");
  if (!res.ok) throw new LoginError("network");
  const body = (await res.json().catch(() => null)) as Session | null;
  if (!body || !body.access) throw new LoginError("network");
  return { access: body.access, refresh: body.refresh, user: body.user };
}
