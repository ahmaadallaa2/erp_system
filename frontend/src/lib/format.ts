import type { TFn } from "./types";
import { COMPANY_SETTINGS } from "./company";

export function moneyText(n: number, digits = 2): string {
  return n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function intText(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

export function pctText(n: number, signed = true, digits = 1): string {
  return (signed && n > 0 ? "+" : "") + n.toFixed(digits) + "%";
}

/** Currency label from the company settings; falls back to the ISO code when the dictionary has no entry. */
export function currencyLabel(t: TFn): string {
  const key = "cur." + COMPANY_SETTINGS.currencyCode;
  const label = t(key);
  return label === key ? COMPANY_SETTINGS.currencyCode : label;
}

export function compactText(n: number, t: TFn): string {
  const a = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  const trim = (v: number) => (Math.round(v * 10) / 10).toString();
  if (a >= 1000000) return sign + Math.round(a / 10000) / 100 + " " + t("unit.m");
  if (a >= 1000) return sign + trim(a / 1000) + " " + t("unit.k");
  return String(n);
}

export interface Scale {
  min: number;
  max: number;
  step: number;
  ticks: number[];
}

/** A "nice" axis scale: step and max covering `maxV` with about `count` intervals. */
export function niceScale(maxV: number, minV = 0, count = 4): Scale {
  const span = Math.max(maxV, 0) - Math.min(minV, 0) || 1;
  const rough = span / count;
  const pow = Math.pow(10, Math.floor(Math.log10(rough)));
  const f = rough / pow;
  const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * pow;
  const max = Math.ceil(Math.max(maxV, 0) / step) * step;
  const min = Math.floor(Math.min(minV, 0) / step) * step;
  const ticks: number[] = [];
  for (let v = min; v <= max + step / 1000; v += step) ticks.push(Math.round(v * 100) / 100);
  return { min, max, step, ticks };
}

/** Lower-cases and folds Arabic letter variants so keyword matching ignores spelling differences. */
export function normalizeAr(s: string): string {
  return s
    .toLowerCase()
    .replace(/[ً-ْـ]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .trim();
}

/** Search folding: normalizeAr plus Arabic-Indic and Persian digits mapped to Latin, so "٠١٢٨" finds "INV-0128". */
export function foldSearch(s: string): string {
  return normalizeAr(s).replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/** A name inside a sentence that is only text: its own direction does not turn the words around it. */
export const isolate = (name: string): string => `\u2068${name}\u2069`;
