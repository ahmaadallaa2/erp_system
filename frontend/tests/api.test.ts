import { beforeEach, expect, test, vi } from "vitest";
import { api, ApiError } from "../src/lib/api";
import { getSession } from "../src/lib/session";
import { serve, signIn, token } from "./helpers";

beforeEach(() => void vi.stubGlobal("location", { ...window.location, replace: vi.fn() }));

test("calls that find the token expired share one renewal", async () => {
  const fresh = token(3600, "fresh");
  signIn({}, token(-10));
  const calls = serve((c) => (c.path === "/auth/refresh/" ? [200, { access: fresh }] : [200, { ok: true }]));
  await Promise.all([api.get("/a/"), api.get("/b/"), api.get("/c/")]);
  expect(calls.filter((c) => c.path === "/auth/refresh/")).toHaveLength(1);
  expect(calls.filter((c) => c.path !== "/auth/refresh/").map((c) => c.token)).toEqual([fresh, fresh, fresh]);
  expect(getSession()?.access).toBe(fresh);
});

test("a refused renewal signs out", async () => {
  signIn({}, token(-10));
  serve(() => [401]);
  await expect(api.get("/a/")).rejects.toBeInstanceOf(ApiError);
  expect(getSession()).toBeNull();
  expect(window.location.replace).toHaveBeenCalledWith("/login");
});

test("a server that is down does not sign out", async () => {
  signIn({}, token(-10));
  serve(() => [503]);
  await expect(api.get("/a/")).rejects.toMatchObject({ status: 503 });
  expect(getSession()).not.toBeNull();
});

test("a refused form has its reason for each field", async () => {
  signIn();
  serve(() => [400, { email: ["Enter a valid email address."], non_field_errors: ["No."] }]);
  await expect(api.post("/x/", {})).rejects.toMatchObject({ status: 400, detail: "Enter a valid email address.", fields: { email: "Enter a valid email address." } });
});
