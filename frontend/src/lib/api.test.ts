import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, apiRequest } from "./api";

function respond(status: number, body: unknown, contentType = "application/json") {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  const fetchMock = vi.fn(async () => new Response(text, { status, headers: { "Content-Type": contentType } }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

async function failure(): Promise<ApiError> {
  try {
    await apiRequest("/sales/invoices/1/post/", "token", { method: "POST" });
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("the request did not fail");
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("apiRequest", () => {
  it("sends the session token and returns the JSON body", async () => {
    const fetchMock = respond(200, [{ id: "1" }]);
    await expect(apiRequest("/sales/invoices/", "abc")).resolves.toEqual([{ id: "1" }]);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer abc");
    expect(init.method).toBe("GET");
  });

  it("sends a body as JSON", async () => {
    const fetchMock = respond(200, {});
    await apiRequest("/x/", "abc", { method: "POST", body: { a: 1 } });
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.body).toBe('{"a":1}');
    expect((init.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
  });

  it("keeps the server's reason from a DRF detail", async () => {
    respond(400, { detail: "ما زالت الفاتورة مسودة." });
    const e = await failure();
    expect(e).toBeInstanceOf(ApiError);
    expect(e.status).toBe(400);
    expect(e.detail).toBe("ما زالت الفاتورة مسودة.");
  });

  it("takes the first validation message from a field error or a list", async () => {
    respond(400, { items: ["Invoice has no items."] });
    expect((await failure()).detail).toBe("Invoice has no items.");
    respond(400, ["Not enough stock."]);
    expect((await failure()).detail).toBe("Not enough stock.");
  });

  it("keeps no reason from an HTML error page or an overlong message", async () => {
    respond(500, "<html>Server Error</html>", "text/html");
    expect((await failure()).detail).toBeNull();
    respond(400, { detail: "x".repeat(301) });
    expect((await failure()).detail).toBeNull();
  });

  it("keeps no reason from an unreadable JSON body", async () => {
    respond(400, "{not json");
    const e = await failure();
    expect(e.status).toBe(400);
    expect(e.detail).toBeNull();
  });
});
