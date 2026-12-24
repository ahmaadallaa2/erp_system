/*
 * Ask Wethaq (rule-based, answers only from the numbers on this page).
 * This is a stand-in for the analytics agent: it matches keywords and reads the current metrics.
 */
import type { TFn } from "../../../lib/types";
import type { Filters, Metrics } from "./types";
import { PARTIAL_DAY } from "./data";
import { currencyLabel, moneyText, normalizeAr, pctText } from "../../../lib/format";
import { periodLabel, segLabel } from "./labels";

export function makeAnswer(question: string, m: Metrics, f: Filters, t: TFn): string {
  const q = normalizeAr(question);
  const has = (re: RegExp) => re.test(q);
  const scope = periodLabel(f, t) + " · " + segLabel(f, t);
  const cur = (n: number) => moneyText(n) + " " + currencyLabel(t);
  const partial = m.hasPartial ? t("ans.partial", { day: PARTIAL_DAY }) : "";

  if (has(/^(مرحبا|اهلا|السلام|هلا|صباح|مساء|hi\b|hello|hey)/) && q.length < 25) return t("ans.hello");
  if (has(/قارن|مقارنه|compare/)) {
    return (
      t("ans.compare", {
        scope, sales: cur(m.sales), purchases: cur(m.purchases), diff: cur(m.sales - m.purchases),
        ratio: (m.sales ? (m.purchases / m.sales) * 100 : 0).toFixed(1),
      }) + partial
    );
  }
  if (has(/ربح|ارباح|خساره|صافي|هامش|profit|\bnet\b|margin|\bloss\b/)) {
    return (
      t("ans.profit", {
        label: m.net < 0 ? t("pnl.netLoss") : t("pnl.netProfit"), scope, net: cur(m.net),
        margin: (m.sales ? (m.net / m.sales) * 100 : 0).toFixed(1), sales: cur(m.sales), expenses: cur(m.expenses),
        trend: pctText(m.trend.net),
      }) + partial
    );
  }
  if (has(/مسود|draft/)) {
    return m.drafts.length ? t("ans.drafts", { n: m.drafts.length, scope }) : t("ans.noDrafts", { scope });
  }
  if (has(/مخزون|منخفض|نفاد|نفد|اصناف|صنف|نقص|ناقص|stock|inventory|\blow\b/)) {
    if (!m.lowStock.length) return t("ans.noLowStock", { total: m.inventoryTotal });
    return t("ans.lowStock", {
      n: m.lowStock.length, total: m.inventoryTotal,
      items: m.lowStock
        .slice(0, 3)
        .map((i) => "• " + t(i.key) + ": " + t("inv.qty", { qty: i.qty, min: i.min, unit: t(i.unit) }))
        .join("\n"),
    });
  }
  if (has(/عميل|عملاء|ذمم|مدين|زبون|زبائن|customer|debtor|owe|receivable/)) {
    const top = m.customers[0];
    return t("ans.customers", {
      scope, recv: cur(m.recv), name: top.name, balance: cur(top.balance), pct: top.pct.toFixed(1),
    });
  }
  if (has(/مورد|دائن|التزام|supplier|payable/)) {
    return t("ans.pay", { scope, pay: cur(m.pay), trend: pctText(m.trend.pay) });
  }
  if (has(/مشتريات|شراء|purchase/)) {
    return t("ans.purchases", { scope, purchases: cur(m.purchases), trend: pctText(m.trend.purchases) }) + partial;
  }
  if (has(/مبيعات|ايراد|بيع|دخل|sales|revenue/)) {
    return t("ans.sales", { scope, sales: cur(m.sales), trend: pctText(m.trend.sales) }) + partial;
  }
  return t("ans.unknown");
}
