export const OUTCOMES = ["answered", "clarification", "refused", "not_available", "failed"] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** A row of GET /analytics/traces/. */
export interface TraceRow {
  id: string;
  created_at: string;
  user_name: string;
  question: string;
  language: "ar" | "en";
  outcome: Outcome;
  error_code: string;
  explanation_source: "llm" | "template" | "";
  grounding_passed: boolean | null;
  timings: { total?: number; llm?: number; tools?: number };
}

export interface TraceCall {
  seq: number;
  tool_name: string;
  params_proposed: unknown;
  params_resolved: unknown;
  status: "ok" | "error" | "timeout" | "denied";
  facts: { scope?: { branch: string | null } } | null;
  facts_sha256: string;
  row_count: number | null;
  duration_ms: number | null;
}

/** GET /analytics/traces/{id}/. */
export interface Trace extends TraceRow {
  answer_text: string;
  ungrounded_numbers: string[] | null;
  clarification: { text: string } | null;
  llm_outputs: { kind: string; text: string }[];
  validation_errors: unknown[];
  model_name: string;
  model_digest: string;
  prompt_version: string;
  agent_version: string;
  calls: TraceCall[];
}
