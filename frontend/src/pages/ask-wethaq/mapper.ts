import type { ApiParam, AskResponse, VizSpec } from "./contract";
import { isNumeric } from "../../components/charts/format";
import type { ChartView, Polarity, TableView } from "../../components/charts/types";
import type { AnswerView, FailCause, RefusedReason, Reply, ToolCall, TurnResult } from "./types";

/** The reply is not what the contract says. The page then shows a failure and no numbers. */
export class BadReplyError extends Error {}

const POLARITY: Record<string, Polarity> = { up_good: "up-good", down_good: "down-good", neutral: "neutral" };
const REFUSALS: RefusedReason[] = ["write_request", "permission_denied", "no_data_scope"];
const FAILURES: Record<string, FailCause> = {
  llm_unavailable: "model",
  llm_model_missing: "model",
  llm_timeout: "timeout",
  tool_timeout: "timeout",
};

/** Parameters shown in a place of their own, not among the filters. */
const NOT_FILTERS = new Set(["metric", "group_by", "start_date", "end_date", "as_of", "period"]);

const cell = (v: unknown): string | null => (v === null || v === undefined || v === "" ? null : String(v));

function paramText(value: ApiParam): string | null {
  if (value !== null && typeof value === "object") return value.name || value.id || null;
  return cell(value);
}

function tableOf(viz: VizSpec, currency: string | undefined): TableView {
  const columns = viz.table.columns.map((c) => {
    const format = c.format ?? (c.field === viz.y?.field ? viz.y.format : undefined);
    return { key: c.field, title: c.title, format, unit: format === "currency" ? currency : undefined, numeric: !!format };
  });
  return { columns, rows: viz.table.rows.map((r) => Object.fromEntries(columns.map((c) => [c.key, cell(r[c.key])]))) };
}

function chartOf(viz: VizSpec, currency: string | undefined): ChartView | undefined {
  const { x, y, mark } = viz;
  if ((mark !== "bar" && mark !== "line") || !x || !y || viz.table.rows.length === 0) return undefined;
  const points = viz.table.rows.map((r) => {
    const value = cell(r[y.field]);
    return { label: cell(r[x.field]) ?? "—", values: [value !== null && isNumeric(value) ? value : null] };
  });
  if (points.every((p) => p.values[0] === null)) return undefined; // nothing to draw: the table says what came
  return { mark, xTitle: x.title, yTitle: y.title, format: y.format, unit: y.unit ?? (y.format === "currency" ? currency : undefined), series: [{ label: y.title, tone: "main" }], points };
}

function answerOf(r: AskResponse): AnswerView {
  const viz = r.viz;
  if (!viz || !Array.isArray(viz.table?.columns) || !Array.isArray(viz.table.rows)) throw new BadReplyError("answered without a table");
  const p = r.provenance;
  const tools: ToolCall[] = (p?.tools ?? []).map((tool) => ({
    name: tool.name,
    params: Object.entries(tool.params ?? {}).flatMap(([key, value]) => {
      const text = paramText(value);
      return text === null ? [] : [{ key, value: text }];
    }),
  }));
  const shown = tools[(viz.source?.tool_call_seq ?? 1) - 1];
  const param = (key: string) => shown?.params.find((x) => x.key === key)?.value;
  const currency = p?.currency || undefined;
  return {
    title: viz.title,
    explanation: r.answer?.trim() ?? "",
    facts: {
      tool: shown?.name,
      metric: param("metric"),
      metricTitle: viz.y?.title || undefined,
      groupBy: param("group_by"),
      groupTitle: viz.x?.title || undefined,
      period: p?.period ? { from: p.period.start_date, to: p.period.end_date } : p?.period === null ? null : undefined,
      scope: p?.scope ?? undefined,
      filters: shown?.params.filter((x) => !NOT_FILTERS.has(x.key)) ?? [],
    },
    kpis: (viz.kpis ?? []).map((k) => ({
      label: k.label,
      value: String(k.value),
      format: k.format,
      unit: k.unit ?? (k.format === "currency" ? currency : undefined),
      delta: k.delta ? { pct: k.delta.pct, label: k.delta.label, polarity: POLARITY[k.delta.polarity] ?? "neutral" } : undefined,
    })),
    chart: chartOf(viz, currency),
    figuresOnly: viz.mark === "kpi" && (viz.kpis ?? []).length > 0,
    table: tableOf(viz, currency),
    empty: r.document_count === 0,
    sources: {
      dataSource: p?.data_source || undefined,
      currency,
      timezone: p?.timezone || undefined,
      updatedAt: p?.data_as_of || undefined,
      documentCount: r.document_count ?? undefined,
      explanation: r.explanation_source ?? undefined,
      tools,
      reference: r.turn_id,
    },
  };
}

function resultOf(r: AskResponse): TurnResult {
  switch (r.outcome) {
    case "answered":
      return { outcome: "answered", answer: answerOf(r) };
    case "clarification":
      return {
        outcome: "clarification",
        prompt: r.clarification?.trim() ?? "",
        candidates: (r.candidates ?? []).map((c) => ({ id: c.id, type: c.type, code: c.code, name: c.name, active: c.is_active })),
      };
    case "not_available":
      return { outcome: "not_available" };
    case "refused":
      return { outcome: "refused", reason: REFUSALS.find((x) => x === r.reason_code) ?? "other" };
    case "failed":
      return { outcome: "failed", cause: FAILURES[r.reason_code ?? ""] ?? "server", reference: r.turn_id };
    default:
      throw new BadReplyError("unknown outcome");
  }
}

/** The one place that turns a reply of the API into what the page renders. It moves and names things; it calculates nothing. */
export function toReply(r: AskResponse): Reply {
  if (!r || typeof r !== "object") throw new BadReplyError("not an object");
  const lang = r.language === "en" ? "en" : "ar";
  return { result: resultOf(r), lang, dir: r.viz?.direction ?? (lang === "ar" ? "rtl" : "ltr"), conversationId: r.conversation_id };
}
