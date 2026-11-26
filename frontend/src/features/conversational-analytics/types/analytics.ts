export type AnalyticsKpi = {
  key: string;
  label: string;
  value: string | number | boolean | null;
};

export type AnalyticsTable = {
  columns: string[];
  rows: Array<Array<string | number | boolean | null>>;
};

export type AnalyticsSeriesPoint = {
  name: string;
  value: number;
  kind?: string;
};

export type AnalyticsVisualization = {
  primary: string;
  chart_type: string | null;
  kpis: AnalyticsKpi[];
  series: AnalyticsSeriesPoint[];
  x_key?: string;
  y_key?: string;
  table: AnalyticsTable | null;
  reason?: string;
  disclaimer?: string;
};

export type AnalyticsAskResponse = {
  status: string;
  question: string;
  answered: boolean;
  intent: {
    tool?: string | null;
    params?: Record<string, unknown>;
    router?: string;
    reason?: string;
  };
  tool_trace: Array<Record<string, unknown>>;
  result: Record<string, unknown> | null;
  visualization: AnalyticsVisualization | null;
  explanation: string;
  explanation_meta: {
    llm_used?: boolean;
    llm_fallback?: boolean;
    grounding?: string;
    llm_error?: string;
  };
  provenance: Record<string, unknown>;
  latency_ms: number;
};

export type AnalyticsTool = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  requires_accounting_permission: boolean;
  result_shape: string;
  backing: string;
  stretch?: boolean;
};

export type ChatTurn = {
  id: string;
  question: string;
  response: AnalyticsAskResponse;
};
