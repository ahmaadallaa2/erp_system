import type { Lang } from "../../lib/types";

/* The view model of Ask Wethaq: what the components render. mapper.ts builds it from the reply of the API (contract.ts).
   Values stay the text the server sent; format.ts prints them. */

/** Whether a rise is good news (sales), bad news (costs) or neither. Comes with the number. */
export type Polarity = "up-good" | "down-good" | "neutral";

export interface Delta {
  /** Signed percentage as decimal text. */
  pct: string;
  polarity: Polarity;
  /** The comparison, in the answer's language. */
  label: string;
}

/** A number as decimal text, how to print it, and its unit (an ISO currency for money). */
export interface Figure {
  value: string;
  format?: string;
  unit?: string;
}

export interface Kpi extends Figure {
  label: string;
  delta?: Delta;
}

export interface ChartView {
  mark: "bar" | "line";
  xTitle: string;
  yTitle: string;
  format?: string;
  unit?: string;
  points: { label: string; value: string | null }[];
}

export interface TableView {
  columns: { key: string; title: string; format?: string; unit?: string; numeric: boolean }[];
  rows: Record<string, string | null>[];
}

/** A period: null means "as it is now", undefined that the server did not say. */
export type Period = { from: string | null; to: string } | null | undefined;
export type Scope = { company: string; branch: string | null } | undefined;

export interface ToolCall {
  name: string;
  params: { key: string; value: string }[];
}

/** What the number on screen is. Always shown, so a right answer to another question can be recognised as one. */
export interface AnswerFacts {
  tool?: string;
  metric?: string;
  /** The title of the value axis, for a tool without a metric parameter. */
  metricTitle?: string;
  groupBy?: string;
  /** The title of the category axis, for a tool without a group_by parameter. */
  groupTitle?: string;
  period: Period;
  scope: Scope;
  /** Everything else that narrows the number: one customer, the first 5. */
  filters: ToolCall["params"];
}

/** Where the numbers come from (FR-23). */
export interface SourcesView {
  dataSource?: string;
  currency?: string;
  timezone?: string;
  updatedAt?: string;
  documentCount?: number;
  explanation?: "llm" | "template";
  tools: ToolCall[];
  /** The turn, for support. */
  reference: string;
}

export interface AnswerView {
  title: string;
  /** Two to four sentences about the numbers (FR-22). */
  explanation: string;
  facts: AnswerFacts;
  kpis: Kpi[];
  /** Without one the answer is its figures or its table. */
  chart?: ChartView;
  /** The figures are the whole answer: their table opens on request. */
  figuresOnly: boolean;
  /** Always there (FR-20): the same data as rows. */
  table: TableView;
  /** The tools ran and the period has no documents. */
  empty: boolean;
  sources: SourcesView;
}

/** A match the agent could not choose between. */
export interface Candidate {
  id: string;
  type: string;
  code: string;
  name: string;
  active: boolean;
}

/** `no_role` is a 403: the account may not use Ask Wethaq at all. */
export type RefusedReason = "write_request" | "permission_denied" | "no_data_scope" | "no_role" | "other";

/** Why there is no reply, or no usable one. */
export type FailCause = "unavailable" | "timeout" | "network" | "question" | "model" | "busy" | "server";

export type TurnResult =
  | { outcome: "answered"; answer: AnswerView }
  | { outcome: "clarification"; prompt: string; candidates: Candidate[] }
  | { outcome: "not_available" }
  | { outcome: "refused"; reason: RefusedReason }
  | { outcome: "failed"; cause: FailCause; reference?: string; /** The server's own words about a refused question. */ detail?: string };

export interface Reply {
  result: TurnResult;
  /** The language and direction of the answer, which follow the question and not the page (FR-02). None when the server did not answer. */
  lang?: Lang;
  dir?: "rtl" | "ltr";
  conversationId?: string;
}

export interface Turn {
  id: string;
  question: string;
  status: "loading" | "done";
  /** Still loading after a while. */
  slow?: boolean;
  /** The match chosen after a clarification; sent again on a retry. */
  candidate?: { id: string; name: string };
  /** The language of the reply; the page's own when there was no reply. */
  lang?: Lang;
  dir?: "rtl" | "ltr";
  conversationId?: string;
  result?: TurnResult;
}
