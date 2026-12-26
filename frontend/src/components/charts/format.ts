import type { TFn } from "../../lib/types";
import type { Figure } from "./types";

/* How figures are printed. Latin digits in both languages (ADR-0002, decision 3). A value is the decimal text of the
   server and is printed as text: grouped, never rounded and never recalculated. */

/** Keeps a date or a number left to right inside Arabic text, and in one piece at the end of a line. */
export const ltr = (s: string): string => "\u2066" + s.replace(/-/g, "\u2060-\u2060") + "\u2069";
/** For files and the clipboard. */
export const withoutMarks = (s: string): string => s.replace(/[\u2060\u2066-\u2069]/g, "");

export const isNumeric = (value: string): boolean => /^[-+]?\d+(\.\d+)?$/.test(value.trim());

/** "1234.5" as "1,234.50" for money, "12.00" as "12" for a count or a quantity. Text that is not a number stays as it is. */
export function formatValue(value: string, format?: string): string {
  if (!format || !isNumeric(value)) return value;
  const [, sign, whole, part = ""] = /^([-+]?)(\d+)(?:\.(\d+))?$/.exec(value.trim()) ?? [];
  const short = part.replace(/0+$/, "");
  const decimals = format === "currency" ? part.padEnd(2, "0") : format === "decimal" ? part : short;
  return sign.replace("+", "") + whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (decimals ? "." + decimals : "") + (format === "percent" ? "%" : "");
}

/** The unit after a number: ر.س or SAR for money, the code itself for a currency without an entry. Counts and quantities have none. */
export function unitText(f: Pick<Figure, "format" | "unit">, t: TFn): string {
  if (f.format !== "currency" || !f.unit) return "";
  const label = t("cur." + f.unit);
  return label.startsWith("cur.") ? f.unit : label;
}

export function figureText(f: Figure, t: TFn): string {
  const unit = unitText(f, t);
  return formatValue(f.value, f.format) + (unit ? " " + unit : "");
}

/** Short form for an axis or a bar, in the unit of the largest value: 1.24M, or 1.24 مليون. */
export function compactValue(value: number, max: number, t: TFn, rtl: boolean): string {
  const [size, key] = ([[1e9, "unit.b"], [1e6, "unit.m"], [1e3, "unit.k"]] as const).find(([n]) => Math.abs(max) >= n) ?? [1, ""];
  const number = (value / size).toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (!key || value === 0) return ltr(number);
  return rtl ? "\u2067" + ltr(number) + " " + t(key) + "\u2069" : number + t(key);
}
