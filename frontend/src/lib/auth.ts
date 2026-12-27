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

const send = (path: string, body: unknown) =>
  fetch(API_BASE + path, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(body) }).catch(() => null);

/** `noMail`: this server has no e-mail settings, so the company admin has to set the password. */
export type LinkAnswer = "sent" | "noMail" | "throttled" | "network";

/** Asks for the e-mail with the link that sets a new password. */
export async function askForLink(email: string, lang: string): Promise<LinkAnswer> {
  const res = await send("/auth/password/forgot/", { email, lang });
  if (res?.ok) return "sent";
  return res?.status === 503 ? "noMail" : res?.status === 429 ? "throttled" : "network";
}

/** Sets the new password with the two parts of the link. `dead`: the link was used, or is too old. */
export async function setNewPassword(uid: string, token: string, password: string): Promise<"done" | "dead" | "throttled" | "network" | { weak: string }> {
  const res = await send("/auth/password/reset/", { uid, token, new_password: password });
  if (res?.ok) return "done";
  if (res?.status === 429) return "throttled";
  if (res?.status !== 400) return "network";
  const body = (await res.json().catch(() => null)) as { new_password?: string[] } | null;
  return body?.new_password?.[0] ? { weak: body.new_password[0] } : "dead";
}
