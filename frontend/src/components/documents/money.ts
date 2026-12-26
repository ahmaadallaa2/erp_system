import { isDecimal, lineCents, toCents } from "../../lib/decimal";
import type { Vat } from "../../lib/vat";
import type { Line } from "./lines";

/*
 * The money of an invoice while it is being written, in cents, with the rounding of the server
 * (backend/apps/core/models/pricing.py). The saved figures always come from the API.
 */

const half = (value: bigint, by: bigint) => (value + by / 2n) / by;
const centsOf = (text: string) => (isDecimal(text) ? toCents(text) : 0n);

/** Quantity × price less the discount of the line; null while a number is missing. */
export function lineValue(line: Line): bigint | null {
  const gross = lineCents(line.quantity, line.price || "0");
  if (gross === null) return null;
  return gross - half(gross * centsOf(line.discount || "0"), 10000n);
}

export interface InvoiceMoney {
  /** The lines, each after its own discount. */
  goods: bigint;
  discount: bigint;
  /** What VAT is added to: after every discount, with shipping and clearance. */
  net: bigint;
  tax: bigint;
  total: bigint;
}

export function invoiceMoney(lines: Line[], discountText: string, extras: bigint, vat: Vat | null): InvoiceMoney {
  const values = lines.map((l) => ({ value: lineValue(l) ?? 0n, taxed: (l.product?.tax ?? "S") === "S" })).sort((a, b) => (a.value < b.value ? -1 : a.value > b.value ? 1 : 0));
  const goods = values.reduce((sum, v) => sum + v.value, 0n);
  const wanted = centsOf(discountText || "0");
  const discount = wanted > goods ? goods : wanted;
  let left = discount;
  let taxable = extras;
  values.forEach((v, i) => {
    const share = i === values.length - 1 ? left : goods ? half(discount * v.value, goods) : 0n;
    left -= share;
    if (v.taxed) taxable += v.value - share;
  });
  const net = goods - discount + extras;
  const tax = vat?.registered ? half(taxable * centsOf(vat.rate), 10000n) : 0n;
  return { goods, discount, net, tax, total: net + tax };
}
