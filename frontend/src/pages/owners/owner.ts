import { queryString } from "../../lib/paged";

export const OWNERS = "/owners";
export const MOVES = "/owners/movements";
export const PROFITS = "/owners/distributions";
/** The API uses the same addresses, with a slash at the end. */
export const at = (path: string, id?: string): string => `${path}/${id ? id + "/" : ""}`;

export interface OwnerRow {
  id: string;
  name: string;
  phone: string;
  notes: string;
  /** Percentages of today, with four decimals. */
  ownership: string;
  profit: string;
  agreed_capital: string;
  opening_capital: string;
  paid: string;
  left: string;
  entitled: string;
  withdrawn: string;
  /** What the company owes the owner; below zero, what they owe it. */
  balance: string;
}

export interface OwnersSummary {
  as_of: string;
  shares_from: string | null;
  owners: OwnerRow[];
  year_profit: string;
  available: string;
  books: { capital: string; capital_difference: string; current: string; current_difference: string };
  waiting: number;
}

export interface ShareTable {
  id: string;
  effective_from: string;
  notes: string;
  is_used: boolean;
  shares: { owner: string; owner_name: string; ownership: string; profit: string }[];
}

export const KINDS = ["capital_in", "capital_out", "deposit", "withdrawal"] as const;
export type Kind = (typeof KINDS)[number];
export type Status = "draft" | "posted" | "approved" | "cancelled";

export interface Movement {
  id: string;
  number: string;
  kind: Kind;
  status: Status;
  date: string;
  owner: string;
  owner_name: string;
  amount: string;
  account: string;
  account_name: string;
  notes: string;
  journal_entry: string | null;
  created_by_name: string | null;
  posted_by_name: string | null;
  posted_at: string | null;
  cancelled_at: string | null;
  cancellation_reason: string;
}

export interface OwnerStatement {
  owner: Pick<OwnerRow, "id" | "name" | "phone" | "agreed_capital" | "opening_capital" | "notes">;
  opening_capital: string;
  capital: string;
  current: string;
  rows: { date: string; kind: Kind | "profit"; number: string; id: string; notes: string; amount: string; capital: string; current: string }[];
}

export interface Part {
  owner: string;
  owner_name: string;
  percent: string;
  amount: string;
}

export interface Proposal {
  shares_from: string;
  net_profit: string;
  earlier: string;
  available: string;
  amount: string;
  lines: Part[];
}

export interface Distribution {
  id: string;
  number: string;
  status: Status;
  date: string;
  period_start: string;
  period_end: string;
  net_profit: string;
  amount: string;
  shares_from: string;
  notes: string;
  journal_entry: string | null;
  created_by_name: string | null;
  approved_by_name: string | null;
  approved_at: string | null;
  cancelled_at: string | null;
  cancellation_reason: string;
  lines: Part[];
}

/** Colours of the owners, in the order of their shares: on ink, and on white. */
const ON_INK = ["var(--color-stage-good)", "var(--color-mark-gold)", "var(--color-navy-soft)", "var(--color-mark-green)", "var(--color-stage-bad)", "var(--color-field-peak)"];
const ON_WHITE = ["var(--color-green)", "var(--color-mark-gold)", "var(--color-navy-chart)", "var(--color-mark-green)", "var(--color-navy-mid)", "var(--color-navy-soft)"];
export const ownerColor = (i: number, ink = false): string => (ink ? ON_INK : ON_WHITE)[i] ?? "var(--color-slate-soft)";

/** "33.3300" as "33.33": a percentage without the zeros that say nothing. */
export const plain = (value: string): string => (value.includes(".") ? value.replace(/\.?0+$/, "") : value);
export const percentText = (value: string): string => plain(value) + "%";

export const newMove = (owner: string, kind: Kind, amount?: string): string => `${MOVES}/new${queryString({ owner, kind, amount })}`;
