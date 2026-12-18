import { describe, expect, it } from "vitest";
import { draftsHref, invoiceListHref, safeInternalPath } from "./routes";

describe("invoiceListHref", () => {
  it("opens the list of the invoice's kind, searched for its number", () => {
    expect(invoiceListHref("SINV-00022")).toBe("/sales?q=SINV-00022");
    expect(invoiceListHref("PINV-00004")).toBe("/purchases?q=PINV-00004");
  });

  it("opens the reversed invoice for a reversal reference", () => {
    expect(invoiceListHref("REV-SINV-00022")).toBe("/sales?q=SINV-00022");
  });

  it("does not link any other reference", () => {
    expect(invoiceListHref("JE-0001")).toBeNull();
    expect(invoiceListHref("sinv-00022")).toBeNull();
    expect(invoiceListHref("")).toBeNull();
    expect(invoiceListHref(null)).toBeNull();
    expect(invoiceListHref(undefined)).toBeNull();
  });

  it("encodes the number in the address", () => {
    expect(invoiceListHref("SINV-00 1&x")).toBe("/sales?q=SINV-00%201%26x");
  });
});

describe("draftsHref", () => {
  it("opens the drafts tab, searched when a number is given", () => {
    expect(draftsHref("sale")).toBe("/sales?tab=draft");
    expect(draftsHref("purchase", "PINV-00009")).toBe("/purchases?tab=draft&q=PINV-00009");
  });
});

describe("safeInternalPath", () => {
  it("accepts a path of this app, with a query or a hash", () => {
    expect(safeInternalPath("/sales?q=SINV-00001")).toBe("/sales?q=SINV-00001");
    expect(safeInternalPath("/")).toBe("/");
    expect(safeInternalPath("/accounting#ledger")).toBe("/accounting#ledger");
  });

  it("rejects anything that could leave the app or is not a page", () => {
    for (const href of ["javascript:alert(1)", "https://evil.test/sales", "//evil.test/sales", "/\\evil.test", "/admin", "sales", "", 42, null, undefined]) {
      expect(safeInternalPath(href), String(href)).toBeNull();
    }
  });
});
