import type { Decision, DecisionRow, Measure, Outcome, Range, Scenario } from "./contract";

/*
 * Development preview only (/decisions?preview=list, /decisions/sample?preview=proposed). Loaded inside an
 * import.meta.env.DEV branch, so a production build does not contain it. The shapes are the ones of the contract.
 */

type Lang = "ar" | "en";
export const DECISION_PREVIEWS = ["awaiting", "proposed", "accepted", "edited", "rejected", "measured"] as const;
export type DecisionPreview = (typeof DECISION_PREVIEWS)[number];

const r = (low: string, expected: string, high: string): Range => ({ low, expected, high });
const A = "sample-line-a", B = "sample-line-b", C = "sample-line-c";
const by = (lang: Lang) => ({ id: "sample-user", name: lang === "ar" ? "مستخدم تجريبي" : "Sample user" });

const scenarios: Scenario[] = [
  { key: "proposal", days_out_of_stock: r("0", "5", "17"), stock_left: r("0.00", "10.00", "44.00"), cash_tied_up: r("0.00", "3230.00", "16860.00"), lines: [
    { line: A, quantity: "32.00", days_out_of_stock: r("0", "2", "6"), stock_left: r("0.00", "2.00", "13.00") },
    { line: B, quantity: "40.00", days_out_of_stock: r("0", "1", "4"), stock_left: r("0.00", "5.00", "20.00") },
    { line: C, quantity: "28.00", days_out_of_stock: r("0", "2", "7"), stock_left: r("0.00", "3.00", "11.00") } ] },
  { key: "own", days_out_of_stock: r("15", "29", "42"), stock_left: r("0.00", "15.00", "31.00"), cash_tied_up: r("0.00", "1800.00", "4450.00"), lines: [
    { line: A, quantity: "20.00", days_out_of_stock: r("3", "9", "15"), stock_left: r("0.00", "0.00", "1.00") },
    { line: B, quantity: "50.00", days_out_of_stock: r("0", "0", "2"), stock_left: r("0.00", "15.00", "30.00") },
    { line: C, quantity: "10.00", days_out_of_stock: r("12", "20", "25"), stock_left: r("0.00", "0.00", "0.00") } ] },
  { key: "nothing", days_out_of_stock: r("64", "76", "85"), stock_left: r("0.00", "0.00", "0.00"), cash_tied_up: r("0.00", "0.00", "0.00"), lines: [
    { line: A, quantity: "0.00", days_out_of_stock: r("20", "25", "28"), stock_left: r("0.00", "0.00", "0.00") },
    { line: B, quantity: "0.00", days_out_of_stock: r("12", "17", "22"), stock_left: r("0.00", "0.00", "0.00") },
    { line: C, quantity: "0.00", days_out_of_stock: r("32", "34", "35"), stock_left: r("0.00", "0.00", "0.00") } ] },
];

export function sampleDecision(preview: DecisionPreview, lang: Lang): Decision {
  const ar = lang === "ar";
  const unit = ar ? "قطعة" : "pcs";
  const doc: Decision = {
    id: "sample", number: "PD-SAMPLE-1", status: "awaiting_own_plan",
    created_at: "2026-12-25T09:00:00Z", created_by: by(lang),
    warehouse: { id: "sample-warehouse", name: ar ? "مخزن تجريبي" : "Sample warehouse" },
    budget: "50000.00", start_date: "2026-12-25", end_date: "2027-01-31",
    lines: [
      { id: A, product: { id: "sample-a", name: ar ? "مكيف سبليت 18000 وحدة (مثال)" : "Split AC 18000 BTU (sample)", sku: "SAMPLE-AC", unit }, lead_time_days: 14, minimum_order: "5.00", stock_now: "12.00", unit_cost: "850.00" },
      { id: B, product: { id: "sample-b", name: ar ? "خلاط 1000 واط (مثال)" : "Blender 1000 W (sample)", sku: "SAMPLE-BL", unit }, lead_time_days: 7, minimum_order: "10.00", stock_now: "40.00", unit_cost: "120.00" },
      { id: C, product: { id: "sample-c", name: ar ? "سخان مياه 50 لترًا (مثال)" : "Water heater 50 L (sample)", sku: "SAMPLE-WH", unit }, lead_time_days: 10, minimum_order: null, stock_now: "3.00", unit_cost: "310.00" },
    ],
    own_plan: null, proposal: null, scenarios: null, decision: null,
  };
  if (preview === "awaiting") return doc;
  doc.status = "proposed";
  doc.own_plan = { saved_at: "2026-12-25T09:05:00Z", total: "26100.00", budget_left: "23900.00", lines: [
    { line: A, quantity: "20.00", total: "17000.00" }, { line: B, quantity: "50.00", total: "6000.00" }, { line: C, quantity: "10.00", total: "3100.00" } ] };
  doc.proposal = { revision: 1, calculated_at: "2026-12-25T09:05:00Z", range_percent: 80, budget_used: "40680.00", budget_left: "9320.00", lines: [
    { line: A, forecast: r("31.00", "42.00", "55.00"), forecast_source: "system", system_forecast: "42.00", quantity: "32.00", total: "27200.00", reasons: ["covers_forecast"] },
    { line: B, forecast: r("60.00", "75.00", "95.00"), forecast_source: "system", system_forecast: "75.00", quantity: "40.00", total: "4800.00", reasons: ["covers_forecast", "minimum_order"] },
    { line: C, forecast: r("20.00", "28.00", "38.00"), forecast_source: "owner", system_forecast: "24.00", quantity: "28.00", total: "8680.00", reasons: ["little_history"] } ] };
  doc.scenarios = scenarios;
  if (preview === "proposed") return doc;
  const final = { decided_at: "2026-12-25T09:20:00Z", decided_by: by(lang) };
  if (preview === "accepted") {
    doc.status = "accepted";
    doc.decision = { ...final, action: "accept", reason: "", total: "40680.00", budget_left: "9320.00", lines: doc.proposal.lines.map(({ line, quantity, total }) => ({ line, quantity, total })) };
  } else if (preview === "rejected") {
    doc.status = "rejected";
    doc.decision = { ...final, action: "reject", reason: ar ? "سننتظر عرض المورّد الجديد." : "We are waiting for the new supplier's offer.", total: "0.00", budget_left: "50000.00", lines: [] };
  } else {
    doc.status = "edited";
    doc.decision = { ...final, action: "edit", reason: ar ? "مساحة المخزن محدودة هذا الشهر." : "Storage space is limited this month.", total: "34800.00", budget_left: "15200.00", lines: [
      { line: A, quantity: "28.00", total: "23800.00" }, { line: B, quantity: "40.00", total: "4800.00" }, { line: C, quantity: "20.00", total: "6200.00" } ] };
  }
  return doc;
}

export function sampleOutcome(preview: DecisionPreview): Outcome {
  const done = preview === "measured";
  const m = (expected: Range, actual: string, position: Measure["position"]): Measure => ({ expected, actual: done ? actual : null, position: done ? position : null });
  if (preview === "accepted" || preview === "rejected") {
    const s = scenarios[preview === "accepted" ? 0 : 2];
    const open = (expected: Range | null): Measure => ({ expected, actual: null, position: null });
    return { state: "not_due", measure_on: "2027-02-01", measured_at: null, basis: preview === "accepted" ? "proposal" : "nothing", days_out_of_stock: open(s.days_out_of_stock), stock_left: open(s.stock_left), cash_tied_up: open(s.cash_tied_up),
      lines: s.lines.map((l) => ({ line: l.line, days_out_of_stock: open(l.days_out_of_stock), stock_left: open(l.stock_left) })) };
  }
  return {
    state: done ? "measured" : "not_due", measure_on: "2027-02-01", measured_at: done ? "2027-02-01T03:00:00Z" : null, basis: "edited",
    days_out_of_stock: m(r("2", "14", "27"), "22", "within"), stock_left: m(r("0.00", "5.00", "32.00"), "12.00", "within"), cash_tied_up: m(r("0.00", "600.00", "10980.00"), "1440.00", "within"),
    lines: [
      { line: A, days_out_of_stock: m(r("0", "4", "9"), "6", "within"), stock_left: m(r("0.00", "0.00", "9.00"), "0.00", "within") },
      { line: B, days_out_of_stock: m(r("0", "1", "4"), "0", "within"), stock_left: m(r("0.00", "5.00", "20.00"), "12.00", "within") },
      { line: C, days_out_of_stock: m(r("2", "9", "14"), "16", "above"), stock_left: m(r("0.00", "0.00", "3.00"), "0.00", "within") },
    ],
  };
}

export function sampleRows(lang: Lang): DecisionRow[] {
  return (["proposed", "awaiting", "accepted", "measured", "rejected"] as const).map((p, i) => {
    const d = sampleDecision(p, lang);
    return { id: "sample", number: `PD-SAMPLE-${5 - i}`, status: d.status, budget: d.budget, warehouse_name: d.warehouse.name, start_date: d.start_date, end_date: d.end_date, created_at: d.created_at, created_by_name: d.created_by.name, decided_at: d.decision?.decided_at ?? null, decided_by_name: d.decision?.decided_by.name ?? null };
  });
}
