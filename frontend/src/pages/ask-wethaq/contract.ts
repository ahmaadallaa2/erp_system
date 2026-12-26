/* The reply of POST /api/analytics/ask/ as agreed in docs/ask-api-contract.md (architecture.md §5.2, §7.1 and §8 with
   the accepted points B1 to B10). Only mapper.ts reads these types; the page renders the view model of types.ts. */

export type Outcome = "answered" | "clarification" | "refused" | "not_available" | "failed";
export type VizIntent = "kpi" | "trend" | "comparison" | "composition" | "distribution" | "table";
export type VizMark = "kpi" | "line" | "bar" | "table" | "none";

export interface AskRequest {
  /** 1 to 1000 characters (FR-01). */
  question: string;
  conversation_id?: string;
  /** One of the candidates of the turn before (B1). */
  candidate_id?: string;
}

export interface ApiDelta {
  /** Signed percentage as decimal text, for example "-8.1". */
  pct: string;
  polarity: "up_good" | "down_good" | "neutral";
  /** The comparison in the answer's language, for example "vs previous month". */
  label: string;
}

export interface ApiKpi {
  label: string;
  value: string;
  format?: string;
  unit?: string | null;
  delta?: ApiDelta | null;
}

export interface VizSpec {
  version: "1";
  intent: VizIntent;
  mark: VizMark;
  language: "ar" | "en";
  direction: "rtl" | "ltr";
  title: string;
  x?: { field: string; type: string; title: string } | null;
  y?: { field: string; type: string; format?: string; unit?: string | null; title: string } | null;
  /** The first one is the main figure (B3). */
  kpis: ApiKpi[];
  table: {
    columns: { field: string; title: string; format?: string }[];
    rows: Record<string, string | number | null>[];
    /** How many there are, also when the table is cut (contract, E2). */
    total_rows?: number;
  };
  /** Counted from 1, in the order of provenance.tools. */
  source: { tool_call_seq: number };
}

export interface ApiCandidate {
  id: string;
  type: string;
  code: string;
  name: string;
  is_active: boolean;
}

/** A resolved parameter. A record comes with its name, so the page never has to show a bare id (contract, E1). */
export type ApiParam = string | number | boolean | null | { id?: string; name?: string };

export interface ApiProvenance {
  tools: { name: string; params: Record<string, ApiParam> }[];
  data_source: string;
  currency: string;
  timezone: string;
  /** Null: the tool takes no period, the figures are as they are now. Without a start: everything up to the end. */
  period?: { start_date: string | null; end_date: string } | null;
  /** `branch` is null for all branches. */
  scope?: { company: string; branch: string | null } | null;
  data_as_of?: string | null;
}

export interface AskResponse {
  turn_id: string;
  conversation_id: string;
  outcome: Outcome;
  language: "ar" | "en";
  answer: string | null;
  explanation_source: "llm" | "template" | null;
  viz: VizSpec | null;
  clarification: string | null;
  candidates: ApiCandidate[];
  /** Why there is no answer (B5). A closed list on the server; one the page does not know gets a general message. */
  reason_code: string | null;
  /** Posted documents behind the numbers; 0 means the period has none (B6). Null when the tool does not count them. */
  document_count: number | null;
  provenance: ApiProvenance | null;
  timings_ms?: { total: number; llm: number; tools: number };
}
