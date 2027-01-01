import { describe, expect, it } from "vitest";
import { code128, QUIET } from "../src/lib/barcode";
import { goodsOf, readOptions, USUAL, withVat } from "../src/pages/labels/label";
import type { Product } from "../src/pages/products/product";

describe("a barcode", () => {
  it("holds digits in pairs, which takes less space", () => {
    // Start, 3 pairs, check: 11 modules each. Stop: 13.
    expect(code128("123456")!.width).toBe(5 * 11 + 13 + 2 * QUIET);
    // Start, 6 pairs, change of set, one digit, check.
    expect(code128("6281000000014")!.width).toBe(10 * 11 + 13 + 2 * QUIET);
    expect(code128("PRD-1")!.width).toBe(7 * 11 + 13 + 2 * QUIET);
  });
  it("ends with its check symbol", () => {
    // "PJJ123C" with set B is the example of the standard: its check value is 55, "3 1 1 3 2 1".
    const { bars, width } = code128("PJJ123C")!;
    const check = width - QUIET - 13 - 11;
    expect(bars.filter(([at]) => at >= check && at < check + 11)).toEqual([[check, 3], [check + 4, 1], [check + 8, 2]]);
  });
  it("does not hold Arabic or nothing", () => {
    expect(code128("صنف")).toBeNull();
    expect(code128("")).toBeNull();
  });
});

const product = { name: "Pen", sku: "P1", barcode: "", unit_name: "Piece", sale_price: "1.50", units: [{ id: "c", unit_name: "Carton", factor: "12.00", barcode: "C1", sale_price: null }, { id: "d", unit_name: "Dozen", factor: "12.00", barcode: "", sale_price: "15.00" }] } as unknown as Product;

describe("a label", () => {
  it("has the barcode and the price of its unit", () => {
    expect(goodsOf(product, "")).toMatchObject({ code: "P1", price: 150n, unit: "Piece" });
    expect(goodsOf(product, "c")).toMatchObject({ code: "C1", price: 1800n });
    expect(goodsOf(product, "d")).toMatchObject({ code: "P1", price: 1500n });
  });
  it("shows the price a buyer pays", () => {
    expect(withVat(999n, "15.00")).toBe(1149n);
    expect(withVat(1000n, "15.00")).toBe(1150n);
  });
  it("starts with the options of last time, unless they make no sense", () => {
    expect(readOptions(JSON.stringify({ ...USUAL, width: 40, parts: ["price", "name"] }))).toMatchObject({ width: 40, parts: ["name", "price"] });
    for (const bad of [null, "x", "{}", JSON.stringify({ ...USUAL, width: 9000 }), JSON.stringify({ ...USUAL, parts: ["x"] })]) expect(readOptions(bad)).toEqual(USUAL);
  });
});
