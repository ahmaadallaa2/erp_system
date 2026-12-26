import { isNumeric, ltr } from "../../components/charts/format";
import type { TFn } from "../../lib/types";
import type { AnswerFacts, Period, Scope } from "./types";

/* The facts of an answer in words. Numbers are printed by components/charts/format.ts. */

/** A dictionary entry, or the server's own word when the page does not know it. */
export function known(t: TFn, key: string, fallback: string): string {
  const text = t(key);
  return text === key ? fallback : text;
}

export const toolText = (t: TFn, name: string): string => known(t, "askpage.tool." + name, name);

export function metricText(f: AnswerFacts, t: TFn): string {
  if (!f.tool) return t("askpage.f.unknown");
  // A report has no metric parameter: the title of the value axis says which of its figures this is.
  if (!f.metric) return f.metricTitle ? t("askpage.f.pair", { a: f.metricTitle, b: toolText(t, f.tool) }) : toolText(t, f.tool);
  return known(t, `askpage.metric.${f.tool}.${f.metric}`, toolText(t, f.tool) + " (" + f.metric + ")");
}

export function groupText(f: AnswerFacts, t: TFn): string {
  if (f.groupBy) return known(t, "askpage.group." + f.groupBy, f.groupBy);
  return f.groupTitle ?? t("askpage.group.none");
}

export function periodText(p: Period, t: TFn): string {
  if (p === undefined) return t("askpage.f.unknown");
  if (p === null) return t("askpage.f.now");
  return p.from ? t("askpage.f.fromTo", { from: ltr(p.from), to: ltr(p.to) }) : t("askpage.f.until", { to: ltr(p.to) });
}

export function scopeText(s: Scope, t: TFn, withCompany = false): string {
  if (!s) return t("askpage.f.unknown");
  const branch = s.branch ?? t("branch.all");
  return withCompany && s.company ? t("askpage.f.pair", { a: s.company, b: branch }) : branch;
}

export function paramText(t: TFn, key: string, value: string): string {
  if (key === "metric" || key === "group_by" || key === "transaction_type" || key === "payment_type") return value;
  if (value === "true" || value === "false") return t("askpage.p." + value);
  return isNumeric(value) || /^\d{4}-\d{2}-\d{2}$/.test(value) ? ltr(value) : value;
}

/** What the number is, as label and text: shown on the card, copied and exported with it. */
export function factRows(f: AnswerFacts, t: TFn): [string, string][] {
  return [
    [t("askpage.f.metric"), metricText(f, t)],
    [t("askpage.f.group"), groupText(f, t)],
    [t("askpage.src.period"), periodText(f.period, t)],
    [t("askpage.src.scope"), scopeText(f.scope, t)],
    ...f.filters.map((x): [string, string] => [known(t, "askpage.p." + x.key, x.key), paramText(t, x.key, x.value)]),
  ];
}
