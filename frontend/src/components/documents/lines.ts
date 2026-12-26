import { ApiError, api } from "../../lib/api";
import { inputText, isDecimal, toCents } from "../../lib/decimal";
import type { TFn } from "../../lib/types";
import type { Errors } from "../ui/form";

/** One line while it is being written. */
export interface Line {
  /** Identifies the row on the page; a line keeps it when it is saved. */
  key: string;
  product: { id: string; name: string; stocked: boolean; tax?: string } | null;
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
  quantity: string;
  created_at: string;
}

let counter = 0;
export const emptyLine = (): Line => ({ key: "new-" + ++counter, product: null, quantity: "", price: "" });
const isEmpty = (l: Line) => !l.product && !l.quantity && !l.price;

/** The API orders lines by a random id; people expect the order they typed. */
export function inTypedOrder<T extends { created_at: string }>(lines: T[]): T[] {
  return [...lines].sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export function toLines<T extends ApiLine>(items: T[], price: (item: T) => string): Line[] {
  return inTypedOrder(items).map((i) => ({
    key: i.id,
    product: { id: i.product, name: i.product_name, stocked: i.product_type !== "service", tax: i.tax_category || undefined },
    quantity: inputText(i.quantity),
    price: inputText(price(i)),
    discount: i.discount_percent && Number(i.discount_percent) ? inputText(i.discount_percent) : "",
  }));
}

/** What is wrong with the lines, keyed `lines.<key>.<field>`. Rows left empty do not count. */
export function checkLines(t: TFn, lines: Line[], price: "required" | "optional" | "none"): Errors {
  const errors: Errors = {};
  const used = lines.filter((l) => !isEmpty(l));
  if (used.length === 0) errors["lines." + (lines[0]?.key ?? "") + ".product"] = t("doc.lines.required");
  for (const l of used) {
    const at = (field: string) => `lines.${l.key}.${field}`;
    if (!l.product) errors[at("product")] = t("doc.product.required");
    if (!isDecimal(l.quantity, 8) || toCents(l.quantity) === 0n) errors[at("quantity")] = t("srv.quantity");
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
      const fields = Object.fromEntries(Object.entries(e.fields).map(([name, m]) => [`lines.${l.key}.${name === priceField ? "price" : name}`, m]));
      throw new ApiError(400, e.detail, Object.keys(fields).length ? fields : { [`lines.${l.key}.quantity`]: e.detail ?? "" });
    }
  }
  return id;
}
