import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, test } from "vitest";
import { LineEditor } from "../src/components/documents/LineEditor";
import { emptyLine, type Line } from "../src/components/documents/lines";
import { follow } from "../src/components/documents/prices";
import { ToastProvider } from "../src/components/ui/Toast";
import { LangProvider } from "../src/lib/i18n";
import type { Session } from "../src/lib/session";
import { serve, signIn } from "./helpers";

const product = (id: string, name: string, sale_price: string) => ({ id, name, sku: id, sale_price, average_cost: "1", unit_name: "Piece", product_type: "storable", tax_category: "S", barcode: "", units: [{ id: id + "-c", product: id, unit: "u", unit_name: "Carton", factor: "12.00", barcode: "CTN-" + id, sale_price: null, is_active: true }] });
const GOODS = [product("a", "Alpha", "10.00"), product("b", "Beta", "20.00")];
/** What the customer agreed on, for the piece and for the carton. */
const AGREED: Record<string, [string, string]> = { a: ["8.00", "90.00"], b: ["15.00", "170.00"] };

let lines: Line[] = [];
let answer = () => {};

function open(start: Line[], { late = false, locked = false, units = true } = {}) {
  signIn();
  const calls = serve(({ path }) => {
    const url = new URL("http://x" + path);
    if (url.pathname === "/sales/prices/") return [200, url.searchParams.get("products")!.split(",").map((id) => ({ product: id, units: [null, id + "-c"].map((unit, i) => ({ unit, factor: i ? "12.00" : "1.00", price: AGREED[id][i], source: "customer", minimum: null })) }))];
    if (url.searchParams.has("ids")) return [200, GOODS.filter((g) => url.searchParams.get("ids")!.split(",").includes(g.id))];
    if (url.pathname === "/inventory/products/") return [200, { count: 2, results: GOODS }];
    if (url.pathname === "/context/" || url.pathname === "/auth/context/") return [200, { company: { lock_prices: locked } }];
    return [200, { company: { lock_prices: locked } }];
  });
  if (late) {
    const now = globalThis.fetch;
    const gate = new Promise<void>((go) => (answer = go));
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      if (String(url).includes("/sales/prices/")) await gate;
      return now(url, init);
    }) as typeof fetch;
  }
  const session = { user: { id: "u1", permissions: ["inventory.product.view"] }, access: {} } as unknown as Session;
  const Page = () => {
    const [now, set] = useState(start);
    lines = now;
    return <LineEditor session={session} lines={now} onChange={set} errors={{}} priceLabel="Price" priceFrom="sale_price" units={units} sale={{ customer: "c" }} />;
  };
  const router = createMemoryRouter([{ path: "*", element: <Page /> }]);
  render(<LangProvider><ToastProvider><RouterProvider router={router} /></ToastProvider></LangProvider>);
  return calls;
}
const pick = async (name: string, typed = name) => {
  const box = screen.getAllByRole("combobox")[0];
  fireEvent.focus(box);
  fireEvent.click(box);
  fireEvent.change(box, { target: { value: typed } });
  const option = await screen.findByRole("option", { name: new RegExp(name) });
  fireEvent.mouseDown(option);
  fireEvent.click(option);
};
const price = () => lines[0].price;
const type = (text: string) => fireEvent.change(screen.getByLabelText(/price/i), { target: { value: text } });
const unit = async (id: string) => fireEvent.change(await screen.findByLabelText(/unit/i), { target: { value: id } });

beforeEach(() => localStorage.setItem("wethaq.lang", "en"));

describe("the price of a line of a sale", () => {
  test("follows the product, also when it is corrected or picked again", async () => {
    open([emptyLine()]);
    await pick("Alpha");
    await waitFor(() => expect(price()).toBe("8"));
    await pick("Beta");
    await waitFor(() => expect(price()).toBe("15"));
    await pick("Alpha");
    await waitFor(() => expect(price()).toBe("8"));
  });
  test("follows the unit when it was not typed", async () => {
    open([emptyLine()]);
    await pick("Alpha");
    await waitFor(() => expect(price()).toBe("8"));
    await unit("a-c");
    await waitFor(() => expect(price()).toBe("90"));
    await unit("");
    await waitFor(() => expect(price()).toBe("8"));
  });
  test("is worked out for the unit when it was typed", async () => {
    open([emptyLine()]);
    await pick("Alpha");
    await waitFor(() => expect(price()).toBe("8"));
    type("7");
    await unit("a-c");
    await new Promise((next) => setTimeout(next, 50));
    expect(price()).toBe("84");
    type("60");
    await unit("");
    expect(price()).toBe("5");
  });
  test("is the typed one again when the unit goes back", async () => {
    open([{ key: "saved", product: { id: "a", name: "Alpha", stocked: true }, unit: { id: "a-c", name: "Carton", factor: "12.00" }, saved: { id: "a-c", name: "Carton", factor: "12.00" }, quantity: "2", price: "88" }]);
    await unit("");
    expect(price()).toBe("7.33");
    await unit("a-c");
    expect(price()).toBe("88");
  });
  test("stays when it was typed before the server answered", async () => {
    open([emptyLine()], { late: true });
    await pick("Alpha");
    await waitFor(() => expect(price()).toBe("10"));
    type("9");
    answer();
    await new Promise((next) => setTimeout(next, 50));
    expect(price()).toBe("9");
  });
  test("of a saved line follows its unit when it was the suggested one", async () => {
    open([{ key: "saved", product: { id: "a", name: "Alpha", stocked: true }, quantity: "1", price: "8" }]);
    await screen.findByLabelText(/unit/i);
    await new Promise((next) => setTimeout(next, 50));
    await unit("a-c");
    await waitFor(() => expect(price()).toBe("90"));
  });
  test("of a saved line counts with the factor of its day", async () => {
    // Six pieces in the carton of the line, and twelve in the one of today.
    const carton = { id: "a-c", name: "Carton", factor: "6.00" };
    open([{ key: "saved", product: { id: "a", name: "Alpha", stocked: true }, unit: carton, saved: carton, quantity: "1", price: "45" }]);
    await new Promise((next) => setTimeout(next, 50));
    expect(price()).toBe("45");
    await unit("");
    await waitFor(() => expect(price()).toBe("8"));
    await unit("a-c");
    await waitFor(() => expect(price()).toBe("45"));
    expect(lines[0].unit?.factor).toBe("6.00");
  });
  test("of a saved line stays when somebody gave another one", async () => {
    open([{ key: "saved", product: { id: "a", name: "Alpha", stocked: true }, quantity: "1", price: "6" }]);
    await new Promise((next) => setTimeout(next, 50));
    expect(price()).toBe("6");
  });
});

test("a scanned carton counts as pieces where a document has no units", async () => {
  open([emptyLine()], { units: false });
  await pick("Alpha", "CTN-a");
  await waitFor(() => expect(lines[0].quantity).toBe("12"));
  expect(lines[0].unit).toBeNull();
});

test("many products are read in a few requests", async () => {
  const many = Array.from({ length: 90 }, (_, i): Line => ({ key: "s" + i, product: { id: "p" + i, name: "P", stocked: true }, quantity: "1", price: "1" }));
  for (const line of many) AGREED[line.product!.id] = ["1", "1"];
  const calls = open(many);
  await waitFor(() => expect(calls.filter((c) => c.path.includes("ids=")).length).toBe(3));
  expect(calls.filter((c) => c.path.startsWith("/sales/prices/")).length).toBe(3);
});

test("what a row does with a suggestion", () => {
  expect(follow("10", "10", "8")).toBe("take");
  expect(follow("9", "10", "8")).toBe("keep");
  expect(follow("8", undefined, "8")).toBe("has");
  expect(follow("9", undefined, "8")).toBe("keep");
  expect(follow("9", "9", "")).toBe("keep");
});
