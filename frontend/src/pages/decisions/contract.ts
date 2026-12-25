/*
 * The API of purchase decisions, as written in docs/decision-api-contract.md (draft, to be agreed with the backend).
 * Amounts, quantities and days are decimal text.
 */

export type DecisionStatus = "awaiting_own_plan" | "proposed" | "accepted" | "edited" | "rejected";
export type DecisionAction = "accept" | "edit" | "reject";
export type ScenarioKey = "proposal" | "own" | "nothing";

/** An estimate: never shown without its low and high. */
export interface Range {
  low: string;
  expected: string;
  high: string;
}

export interface Person {
  id: string;
  name: string;
}

export interface DecisionRow {
  id: string;
  number: string;
  status: DecisionStatus;
  budget: string;
  warehouse_name: string;
  start_date: string;
  end_date: string;
  created_at: string;
  created_by_name: string;
  decided_at: string | null;
  decided_by_name: string | null;
}

export interface DecisionLine {
  id: string;
  product: { id: string; name: string; sku: string; unit: string };
  lead_time_days: number;
  minimum_order: string | null;
  stock_now: string;
  unit_cost: string;
}

/** Quantities someone chose, with the totals of the server. */
export interface Plan {
  total: string;
  budget_left: string;
  lines: { line: string; quantity: string; total: string }[];
}

export interface Proposal {
  revision: number;
  calculated_at: string;
  range_percent: number | null;
  budget_used: string;
  budget_left: string;
  lines: {
    line: string;
    forecast: Range;
    forecast_source: "system" | "owner";
    system_forecast: string;
    quantity: string;
    total: string;
    reasons: string[];
  }[];
}

export interface Scenario {
  key: ScenarioKey;
  days_out_of_stock: Range;
  stock_left: Range | null;
  cash_tied_up: Range;
  lines: { line: string; quantity: string; days_out_of_stock: Range; stock_left: Range }[];
}

export interface Decision {
  id: string;
  number: string;
  status: DecisionStatus;
  created_at: string;
  created_by: Person;
  warehouse: Person;
  budget: string;
  start_date: string;
  end_date: string;
  lines: DecisionLine[];
  own_plan: (Plan & { saved_at: string }) | null;
  proposal: Proposal | null;
  scenarios: Scenario[] | null;
  decision: (Plan & { action: DecisionAction; reason: string; decided_at: string; decided_by: Person }) | null;
}

export interface Measure {
  expected: Range | null;
  actual: string | null;
  position: "below" | "within" | "above" | null;
}

export interface Outcome {
  state: "not_due" | "measured";
  measure_on: string;
  measured_at: string | null;
  basis: "proposal" | "edited" | "nothing";
  days_out_of_stock: Measure;
  stock_left: Measure;
  cash_tied_up: Measure;
  lines: { line: string; days_out_of_stock: Measure; stock_left: Measure }[];
}

export interface NewDecision {
  warehouse: string;
  budget: string;
  start_date: string;
  end_date: string;
  lines: { product: string; lead_time_days: number; minimum_order: string | null }[];
}

export interface LineQuantity {
  line: string;
  quantity: string;
}

export interface Decide {
  revision: number;
  action: DecisionAction;
  reason?: string;
  lines?: LineQuantity[];
}
