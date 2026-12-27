import type { Lang } from "../../lib/types";

export const EMPLOYEES = "/employees";
export const ADVANCES = "/advances";
export const PAYROLL = "/payroll";
const API: Record<string, string> = { [EMPLOYEES]: "/payroll/employees/", [ADVANCES]: "/payroll/advances/", [PAYROLL]: "/payroll/runs/" };
/** The API address of a list, or of one record of it. */
export const at = (list: string, id?: string): string => API[list] + (id ? id + "/" : "");

export interface Employee {
  id: string;
  number: string;
  name: string;
  job_title: string;
  phone: string;
  branch: string;
  branch_name: string;
  hired_on: string;
  left_on: string | null;
  notes: string;
  /** Of this month. Null: no salary yet. */
  monthly_salary: string | null;
  /** Advances that are not paid back yet. */
  owes: string;
}

export const PARTS = ["basic", "housing", "transport", "other"] as const;
export type Parts = Record<(typeof PARTS)[number], string>;

export interface Salary extends Parts {
  id: string;
  effective_from: string;
  total: string;
  is_used: boolean;
}

export type AdvanceStatus = "requested" | "approved" | "rejected" | "paid" | "cancelled";

export interface Advance {
  id: string;
  number: string;
  status: AdvanceStatus;
  date: string;
  employee: string;
  employee_name: string;
  branch_name: string;
  amount: string;
  instalment: string;
  first_month: string;
  reason: string;
  repaid: string;
  balance: string;
}

export interface Repayment {
  id: string;
  date: string;
  amount: string;
  run: string | null;
  run_number: string | null;
  month: string | null;
  account_name: string | null;
  journal_entry: string | null;
}

export interface AdvanceDetail extends Advance {
  account_name: string | null;
  paid_on: string | null;
  paid_by_name: string | null;
  created_by_name: string | null;
  decided_by_name: string | null;
  decided_at: string | null;
  decision_note: string;
  journal_entry: string | null;
  cancelled_at: string | null;
  cancellation_reason: string;
  /** Null for a user who may not see salaries. */
  employee_money: { monthly_salary: string | null; owes: string } | null;
  repayments: Repayment[];
}

export type RunStatus = "draft" | "submitted" | "approved" | "paid" | "cancelled";

export interface RunRow {
  id: string;
  number: string;
  status: RunStatus;
  month: string;
  branch: string;
  branch_name: string;
  employees: number;
  cost: string;
  net: string;
}

export interface RunLine extends Parts {
  id: number;
  employee: string;
  employee_name: string;
  employee_number: string;
  job_title: string;
  /** For a whole month. */
  salary: string;
  days: number;
  /** For the days worked. */
  due: string;
  addition: string;
  addition_note: string;
  deduction: string;
  deduction_note: string;
  advance: string;
  net: string;
  owes: string | null;
  warnings: string[];
}

export interface Run extends RunRow {
  notes: string;
  returned_note: string;
  created_at: string;
  created_by_name: string | null;
  submitted_by_name: string | null;
  submitted_at: string | null;
  approved_by_name: string | null;
  approved_at: string | null;
  journal_entry: string | null;
  account_name: string | null;
  paid_on: string | null;
  paid_by_name: string | null;
  payment_entry: string | null;
  cancelled_at: string | null;
  cancellation_reason: string;
  totals: Record<"due" | "addition" | "deduction" | "advance" | "net", string>;
  missing: { id: string; name: string }[];
  lines: RunLine[];
}

export interface Payslip extends RunLine {
  month: string;
  run: string;
  run_number: string;
  status: RunStatus;
}

export interface Summary {
  as_of: string;
  month: string;
  employees: number;
  without_salary: number;
  salaries: string;
  branches: { branch: string; name: string; employees: number; salaries: string; run: Pick<RunRow, "id" | "number" | "status" | "net"> | null }[];
  months: { month: string; cost: string; net: string }[];
  advances: { left: string; count: number };
  waiting: Record<"advances_to_approve" | "advances_to_pay" | "runs_to_approve" | "runs_to_pay", number | null>;
}

const LONG = { ar: new Intl.DateTimeFormat("ar-EG-u-nu-latn", { month: "long", year: "numeric", timeZone: "UTC" }), en: new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }) };
const SHORT = { ar: new Intl.DateTimeFormat("ar-EG-u-nu-latn", { month: "short", timeZone: "UTC" }), en: new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" }) };
/** The name of the month of a day, "October 2026". */
export const monthText = (day: string, lang: Lang, short = false): string => (short ? SHORT : LONG)[lang].format(new Date(day + "T00:00:00Z"));

/** The first day of the month that is `count` months after the month of `day`. */
export function monthFrom(day: string, count: number): string {
  const all = Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1 + count;
  return `${Math.floor(all / 12)}-${String((all % 12) + 1).padStart(2, "0")}-01`;
}

/** Months to choose from, the newest first. */
export const monthChoices = (last: string, count: number, lang: Lang) => Array.from({ length: count }, (_, i) => monthFrom(last, -i)).map((value) => ({ value, label: monthText(value, lang) }));
