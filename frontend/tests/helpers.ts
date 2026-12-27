import { vi } from "vitest";

const part = (value: object) => btoa(JSON.stringify(value)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

/** A token that ends in `seconds` from now. The signature means nothing here: only the server checks it. */
export const token = (seconds: number, name = "x") => [part({ alg: "HS256" }), part({ exp: Math.floor(Date.now() / 1000) + seconds, name }), "signature"].join(".");

export function signIn(user: object = {}, access = token(3600), refresh = token(86400)) {
  localStorage.setItem("wethaq.auth", JSON.stringify({ access, refresh, user: { id: "u1", ...user } }));
}

export interface Call {
  method: string;
  path: string;
  body: unknown;
  token: string | null;
}

/** The server of a test: `answer` gets each call, and gives its status and its body. */
export function serve(answer: (call: Call) => [status: number, body?: unknown]) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    const call = { method: init.method ?? "GET", path: String(url).replace(/^.*\/api/, ""), body: init.body ? JSON.parse(String(init.body)) : undefined, token: headers.get("Authorization")?.replace("Bearer ", "") ?? null };
    calls.push(call);
    const [status, body] = answer(call);
    return new Response(status === 204 ? null : JSON.stringify(body ?? {}), { status, headers: { "Content-Type": "application/json" } });
  });
  return calls;
}
