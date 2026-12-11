import type { NumberFormat } from "./types";

/* Number formatting for answers. Latin digits in both languages (ADR-0002 decision 3), so one locale is used. */
const LOCALE = "en-US";

const fmt = {
  currency: new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  integer: new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 }),
  decimal: new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  percent: new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
  compact: new Intl.NumberFormat(LOCALE, { notation: "compact", maximumFractionDigits: 2 }),
};

export function formatNumber(value: number, format: NumberFormat): string {
  if (format === "percent") return fmt.percent.format(value) + "%";
  return fmt[format].format(value);
}

/** Currency label for an ISO code (ر.س / SAR); the code itself when the dictionary has no entry. */
export function currencyUnit(code: string | undefined, t: (key: string) => string): string {
  if (!code) return "";
  const key = "cur." + code;
  const label = t(key);
  return label === key ? code : label;
}

/** Short form for chart labels in the unit of the largest value, so a series reads 1.24M and 0.76M.
    Pass words (with a space) for Arabic: 1.24 مليون. */
export function formatCompact(value: number, max = value, words?: { b: string; m: string; k: string }): string {
  const units: [number, string][] = words ? [[1e9, " " + words.b], [1e6, " " + words.m], [1e3, " " + words.k]] : [[1e9, "B"], [1e6, "M"], [1e3, "K"]];
  const unit = units.find(([n]) => Math.abs(max) >= n);
  if (!unit) return fmt.integer.format(value);
  return new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 2 }).format(value / unit[0]) + unit[1];
}

/** Absolute percentage with one decimal, for example 12.4%. The sign is shown by the arrow. */
export function formatPctAbs(value: number): string {
  return fmt.percent.format(Math.abs(value)) + "%";
}
