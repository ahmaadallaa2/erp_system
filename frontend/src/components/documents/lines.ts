import { ApiError, api } from "../../lib/api";
import { inputText, isDecimal, quantityText, toCents } from "../../lib/decimal";
import type { TFn } from "../../lib/types";
import type { Errors } from "../ui/form";
import { isTracked, type LotEntry, type Tracked, type TrackedOn, type Tracking } from "./lots";

/** One line while it is being written. */
export interface Line {
  /** Identifies the row on the page; a line keeps it when it is saved. */
  key: string;
  product: ({ id: string; name: string; stocked: boolean; tax?: string } & Tracked) | null;
  /** The serial numbers or batches of a tracked product. */
  lots?: LotEntry[];
  /** Another unit of the product. Null for its own one. `factor`: how many of the product's own unit are in it. */
  unit?: { id: string; name: string; factor: string } | null;
  /** The unit the line was saved with. It keeps its factor, also when that of the product has changed since. */
  saved?: Line["unit"];
  /** Of that unit, and so is the price. */
  quantity: string;
  /** The price of an invoice line or the cost of a stock line. */
  price: string;
  /** Percent off, on an invoice line. */
  discount?: string;
}

/** A saved line, as the invoice and stock APIs send it. */
export interface ApiLine {
  id: string;
  product: string;
  product_name: string;
  product_sku: string;
  /** Invoice lines only: stock documents have no services. */
  product_type?: string;
  discount_percent?: string;
  /** Empty when the company was not registered for VAT. */
  tax_category?: string;
  unit_name: string;
  /** In the unit of the product. */
  quantity: string;
  /** What was typed, when the line is in another unit of the product. */
  unit?: string | null;
  entered_unit_name?: string | null;
  unit_factor?: string | null;
  entered_quantity?: string | null;
  entered_price?: string | null;
  lots?: LotEntry[];
  tracking?: Tracking;
  tracked_on?: TrackedOn;
  created_at: string;
}

let counter = 0;
export const emptyLine = (): Line => ({ key: "new-" + ++counter, product: null, quantity: "", price: "" });
const isEmpty = (l: Line) => !l.product && !l.quantity && !l.price;

/** The API orders lines by a random id; people expect the order they typed. */
export function inTypedOrder<T extends { created_at: string }>(lines: T[]): T[] {
  return [...lines].sort((a, b) => a.created_at.localeCompare(b.created_at));
}

const writtenIn = (i: ApiLine): Line["unit"] => (i.unit ? { id: i.unit, name: i.entered_unit_name ?? "", factor: i.unit_factor ?? "1" } : null);

export function toLines<T extends ApiLine>(items: T[], price: (item: T) => string): Line[] {
  return inTypedOrder(items).map((i) => ({
    key: i.id,
    product: { id: i.product, name: i.product_name, stocked: i.product_type !== "service", tax: i.tax_category || undefined, tracking: i.tracking, tracked_on: i.tracked_on },
    lots: i.lots ?? [],
    unit: writtenIn(i),
    saved: writtenIn(i),
    quantity: inputText(i.entered_quantity ?? i.quantity),
    price: inputText(i.entered_price ?? price(i)),
    discount: i.discount_percent && Number(i.discount_percent) ? inputText(i.discount_percent) : "",
  }));
}

/** The numbers of a line, for a document that moves stock. */
export const withLots = (l: Line) => (isTracked(l.product) ? { lots: l.lots ?? [] } : {});

/** The quantity and the price of a line as the API takes them. */
export const inUnit = (l: Line, price: string) => (l.unit ? { unit: l.unit.id, entered_quantity: l.quantity, [price === "unit_price" ? "entered_price" : price]: l.price || "0" } : { unit: null, quantity: l.quantity, [price]: l.price || "0" });

/** The quantity in the unit of the product, in hundredths. Null while it is not a number, or when it has more than two decimals. */
export function baseQuantity(l: Line): bigint | null {
  if (!isDecimal(l.quantity, 8)) return null;
  const quantity = toCents(l.quantity);
  if (!l.unit) return quantity;
  const product = quantity * toCents(l.unit.factor);
  return product % 100n === 0n ? product / 100n : null;
}

/** A saved line as it is read: in the unit it was written in, with the quantity in the unit of the product beside it. */
export function asWritten(i: Omit<ApiLine, "id" | "created_at"> & { unit_price?: string }): { quantity: string; unit: string; price: string } {
  if (!i.unit) return { quantity: i.quantity, unit: i.unit_name, price: i.unit_price ?? "" };
  return { quantity: i.entered_quantity ?? "0", unit: `${i.entered_unit_name} (${quantityText(i.quantity)} ${i.unit_name})`, price: i.entered_price ?? i.unit_price ?? "" };
}

const PLACES: Record<string, string> = { entered_quantity: "quantity", unit: "quantity", entered_price: "price" };

/** What is wrong with the lines, keyed `lines.<key>.<field>`. Rows left empty do not count. */
export function checkLines(t: TFn, lines: Line[], price: "required" | "optional" | "none"): Errors {
  const errors: Errors = {};
  const used = lines.filter((l) => !isEmpty(l));
  if (used.length === 0) errors["lines." + (lines[0]?.key ?? "") + ".product"] = t("doc.lines.required");
  for (const l of used) {
    const at = (field: string) => `lines.${l.key}.${field}`;
    if (!l.product) errors[at("product")] = t("doc.product.required");
    if (!isDecimal(l.quantity, 8) || toCents(l.quantity) === 0n) errors[at("quantity")] = t("srv.quantity");
    else if (baseQuantity(l) === null) errors[at("quantity")] = t("unit.doesNotFit");
    if (price !== "none" && !(price === "optional" && l.price === "") && !isDecimal(l.price, 8)) errors[at("price")] = t("doc.price.required");
    if (l.discount && (!isDecimal(l.discount) || Number(l.discount) > 100)) errors[at("discount")] = t("vat.percent.wrong");
  }
  return errors;
}

export interface Saved {
  /** Id of the document, once the server has it. */
  id: string | null;
  /** The lines the server has, by row: their id and what was last sent. */
  lines: Map<string, { id: string; sent: string }>;
}

export const nothingSaved = (): Saved => ({ id: null, lines: new Map() });

export function savedFrom(id: string, lines: Line[], body: (l: Line) => object): Saved {
  return { id, lines: new Map(lines.map((l) => [l.key, { id: l.key, sent: JSON.stringify(body(l)) }])) };
}

interface SaveRequest {
  /** Path of the document list, for example "/sales/invoices/". */
  path: string;
  header: object;
  linesPath: string;
  /** The field of a line that names its document. */
  parent: "invoice" | "transaction";
  lines: Line[];
  body: (line: Line) => object;
  /** The name the API gives the price field, to place its messages. */
  priceField: string;
  /** What the server already has. It is brought up to date after every step, so a second try sends only the rest. */
  saved: Saved;
}

/**
 * Saves a draft: its header, then each line that is new, changed or removed. The API has one call per line, so a
 * refused line leaves the draft with the lines before it; the message says so and the next save goes on from there.
 */
export async function saveDocument({ path, header, linesPath, parent, lines, body, priceField, saved }: SaveRequest): Promise<string> {
  if (saved.id) await api.patch(`${path}${saved.id}/`, header);
  else saved.id = (await api.post<{ id: string }>(path, header)).id;
  const id = saved.id;

  const used = lines.filter((l) => !isEmpty(l));
  const keys = new Set(used.map((l) => l.key));
  for (const [key, line] of [...saved.lines])
    if (!keys.has(key)) {
      await api.del(`${linesPath}${line.id}/`);
      saved.lines.delete(key);
    }
  for (const l of used) {
    const before = saved.lines.get(l.key);
    const sent = JSON.stringify(body(l));
    if (before?.sent === sent) continue;
    try {
      const line = before
        ? await api.patch<{ id: string }>(`${linesPath}${before.id}/`, body(l))
        : await api.post<{ id: string }>(linesPath, { ...body(l), [parent]: id });
      saved.lines.set(l.key, { id: line.id, sent });
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 400) throw e;
      const fields = Object.fromEntries(Object.entries(e.fields).map(([name, m]) => [`lines.${l.key}.${name === priceField ? "price" : (PLACES[name] ?? name)}`, m]));
      throw new ApiError(400, e.detail, Object.keys(fields).length ? fields : { [`lines.${l.key}.${/^The price of|^You may not give a discount/.test(e.detail ?? "") ? "price" : "quantity"}`]: e.detail ?? "" });
    }
  }
  return id;
}
