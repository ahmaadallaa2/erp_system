/* Ask Wethaq types.
   1. The backend contract, from docs/04-design/architecture.md §5.2, §7.1 and §8. Keep in step with the backend.
   2. The view model the components render. A mapper from the contract to the view model is added when the
      analytics agent API exists; until then only the design fixtures (dev preview) produce view models. */

export type Outcome = "answered" | "clarification" | "refused" | "not_available" | "failed";

export type VizIntent = "kpi" | "trend" | "comparison" | "composition" | "distribution" | "table";
export type VizMark = "kpi" | "line" | "bar" | "table" | "none";

export interface VizSpec {
  version: "1";
  intent: VizIntent;
  mark: VizMark;
  language: "ar" | "en";
  direction: "rtl" | "ltr";
  title: string;
  x?: { field: string; type: string; title: string };
  y?: { field: string; type: string; format?: string; unit?: string; title: string };
  kpis: { label: string; value: string }[];
  table: {
    columns: { field: string; title: string; format?: string }[];
    rows: Record<string, string>[];
  };
  source: { tool_call_seq: number };
}

/* ---------- View model ---------- */

/** How a number is printed. Every number shown comes from a tool result, never from the model. */
export type NumberFormat = "currency" | "integer" | "decimal" | "percent";

export interface Stat {
  label: string;
  value: number;
  format: NumberFormat;
}

/** Whether a rise is good news (sales), bad news (receivables overdue, costs) or neither. Comes with the metric. */
export type Polarity = "up-good" | "down-good" | "neutral";

export interface Delta {
  /** Signed percentage, for example 12.4 or -8.1. */
  pct: number;
  /** Default "up-good". */
  polarity?: Polarity;
  /** The comparison, in the answer's language, for example "vs previous month". */
  vsLabel: string;
}

export interface BarPoint {
  label: string;
  value: number;
  /** The period the question asked about; drawn darker and labelled. */
  highlight?: boolean;
}

export interface TableColumn {
  key: string;
  title: string;
  numeric?: boolean;
  /** Signed change, coloured by what it means (see polarity); grey for a dash. */
  delta?: boolean;
  /** Default "up-good". */
  polarity?: Polarity;
  /** The main figure: bold in the highlighted row and in the total. */
  emphasis?: boolean;
  /** Column width in px; columns without one share the rest. */
  width?: number;
}

export interface TableData {
  columns: TableColumn[];
  rows: Record<string, string>[];
  total?: Record<string, string>;
  /** Index of the row the question asked about (frame I). */
  highlightRow?: number;
  /** Key of the column the rows are sorted by (newest first), marked with an arrow. */
  sortedBy?: string;
}

/** Where the numbers come from and how they were worked out (frame J, FR-23). Values are in the answer's language. */
export interface SourcesView {
  dataSource: string;
  period: string;
  scope: string;
  records: string;
  filters: string;
  updatedAt?: string;
  formulas: string[];
  /** Opens the source records in their ERP screen. */
  link?: { label: string; href: string };
  /** Query reference, for support. */
  reference?: string;
}

export interface AnswerView {
  title: string;
  subtitle: string;
  main?: { value: number; format: NumberFormat; delta?: Delta };
  stats: Stat[];
  chart?: { kind: "bar"; points: BarPoint[] };
  /** Which view opens first; the chart when there is one. */
  defaultView?: "chart" | "table";
  /** The tools ran but found nothing for the period (frame K); message says what was looked for. */
  empty?: { message: string };
  /** ISO currency of money values (provenance.currency), for example SAR. */
  currency?: string;
  /** Always present (FR-20): the same data as rows. */
  table: TableData;
  sources?: SourcesView;
  /** Open the sources panel at first (dev preview of frame J). */
  defaultSourcesOpen?: boolean;
  /** Server time of the data, already formatted. */
  updatedAt?: string;
  /** Follow-up questions offered under the answer. */
  suggestions: string[];
}

/** A match the agent could not choose between (frame C). */
export interface Candidate {
  id: string;
  label: string;
  /** Kind and place, for example "Customer · Riyadh". */
  meta: string;
}

export type TurnResult =
  | { outcome: "answered"; answer: AnswerView }
  /** Frame C. prompt is the agent's question back, in the question's language. */
  | { outcome: "clarification"; prompt: string; candidates: Candidate[] }
  /** Frame E. Questions that can be answered instead. */
  | { outcome: "not_available"; suggestions: string[] }
  /** Frame F. message explains why; action points to the screen that can do it. */
  | { outcome: "refused"; message: string; action?: { label: string; href: string }; reason?: "write" | "permission" }
  /** Frame G. reference identifies the trace for support. */
  | { outcome: "failed"; reference?: string; unavailable?: boolean };

export interface Turn {
  id: string;
  question: string;
  status: "loading" | "done";
  /** Still loading after a while (frame O). */
  slow?: boolean;
  result?: TurnResult;
  /** One-line summary for the "Earlier answers" list when no full answer is kept. */
  summary?: string;
}
