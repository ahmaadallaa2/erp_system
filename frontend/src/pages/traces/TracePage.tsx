import { useCallback, type ReactNode } from "react";
import { useParams } from "react-router";
import { orBlank } from "../../components/ui/badges";
import { PageShell } from "../../components/ui/PageShell";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { api } from "../../lib/api";
import { momentText } from "../../lib/dates";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { OutcomeBadge } from "./OutcomeBadge";
import type { Trace, TraceCall } from "./trace";
import "./traces.css";

/** Data as it is stored. Always left to right, with names in their own direction. */
function Raw({ title, value }: { title: string; value: unknown }) {
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  return (
    <details className="trace-raw">
      <summary>{title}</summary>
      <pre dir="ltr" tabIndex={0}>{text}</pre>
    </details>
  );
}

/** Where the time went, as one bar with its figures written out under it. */
function TimeBar({ timings }: { timings: Trace["timings"] }) {
  const { t } = useI18n();
  const total = timings.total ?? 0;
  const llm = timings.llm ?? 0;
  const tools = timings.tools ?? 0;
  const parts = [["llm", llm], ["tools", tools], ["other", Math.max(0, total - llm - tools)]] as const;
  return (
    <>
      <div className="trace-time" aria-hidden="true">{total > 0 && parts.map(([key, ms]) => <span key={key} className={"trace-time__" + key} style={{ inlineSize: `${(ms / total) * 100}%` }} />)}</div>
      <ul className="trace-time__key">
        {parts.map(([key, ms]) => <li key={key}><span className={"trace-time__dot trace-time__" + key} aria-hidden="true" />{t("tr.time." + key)}: {t("tr.ms", { n: ms.toLocaleString("en-US") })}</li>)}
      </ul>
    </>
  );
}

function Call({ call }: { call: TraceCall }) {
  const { t } = useI18n();
  return (
    <li className="trace-call">
      <h3 className="trace-call__title"><span className="num">{call.seq}</span> {t("askpage.tool." + call.tool_name)} <span className="status status--draft">{t("tr.call." + call.status)}</span></h3>
      <dl className="detail">
        <div><dt>{t("tr.c.took")}</dt><dd>{orBlank(call.duration_ms !== null && t("tr.ms", { n: call.duration_ms }))}</dd></div>
        <div><dt>{t("tr.call.rows")}</dt><dd>{orBlank(call.row_count)}</dd></div>
        <div className="trace-call__hash"><dt>{t("tr.call.hash")}</dt><dd>{orBlank(call.facts_sha256 && <code dir="ltr">{call.facts_sha256}</code>)}</dd></div>
      </dl>
      <Raw title={t("tr.call.proposed")} value={call.params_proposed} />
      <Raw title={t("tr.call.resolved")} value={call.params_resolved} />
      {call.facts && <Raw title={t("tr.call.facts")} value={call.facts} />}
    </li>
  );
}

/** One question from the plan of the model to the figures, to see why an answer is what it is. */
export function TracePage({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  const { id = "" } = useParams();
  const { status, data, forbidden, missing, reload } = useRemote<Trace | null>(useCallback(() => api.get<Trace>(`/analytics/traces/${id}/`), [id]), null, true);

  const body = (): ReactNode => {
    if (status === "error") return <ErrorState forbidden={forbidden} missing={missing} retry={reload} />;
    if (!data) return <LoadingCard />;
    const shown = data.outcome === "clarification" ? data.clarification?.text : data.answer_text;
    const scope = data.calls.find((c) => c.facts?.scope)?.facts?.scope;
    return (
      <>
        <div className="panel">
          <div className="doc-head__badges"><OutcomeBadge outcome={data.outcome} /></div>
          <p className="trace-question" dir="auto">{data.question}</p>
          <dl className="detail">
            <div><dt>{t("tr.c.user")}</dt><dd><bdi>{data.user_name}</bdi></dd></div>
            <div><dt>{t("tr.c.when")}</dt><dd>{momentText(data.created_at, lang)}</dd></div>
            {scope && <div><dt>{t("ui.branch")}</dt><dd>{scope.branch ? <bdi>{scope.branch}</bdi> : t("branch.all")}</dd></div>}
            {data.error_code && <div><dt>{t("tr.reason")}</dt><dd><code dir="ltr">{data.error_code}</code></dd></div>}
          </dl>
          {shown && (
            <>
              <h2 className="panel__title">{t(data.outcome === "clarification" ? "tr.back" : "tr.answer")}</h2>
              <p className="doc-notes" dir="auto">{shown}</p>
            </>
          )}
          {data.grounding_passed !== null && (
            <>
              <h2 className="panel__title">{t("tr.check")}</h2>
              <p className="doc-notes">{t(data.grounding_passed ? "tr.check.pass" : "tr.check.fail")}</p>
              {!!data.ungrounded_numbers?.length && <p className="doc-notes">{t("tr.check.bad", { list: data.ungrounded_numbers.join(lang === "ar" ? "، " : ", ") })}</p>}
            </>
          )}
        </div>
        <div className="panel">
          <h2 className="panel__title">{t("tr.time")}</h2>
          <TimeBar timings={data.timings} />
          <dl className="detail trace-versions">
            <div><dt>{t("tr.model")}</dt><dd><bdi>{data.model_name}</bdi></dd></div>
            <div><dt>{t("tr.prompt")}</dt><dd><bdi>{data.prompt_version}</bdi></dd></div>
            <div><dt>{t("tr.version")}</dt><dd><bdi>{data.agent_version.slice(0, 12)}</bdi></dd></div>
          </dl>
        </div>
        <div className="panel">
          <h2 className="panel__title">{t("tr.calls")}</h2>
          {data.calls.length ? <ol className="trace-calls">{data.calls.map((c) => <Call key={c.seq} call={c} />)}</ol> : <p className="doc-notes">{t("tr.calls.none")}</p>}
          {data.llm_outputs.length > 0 && <Raw title={t("tr.outputs")} value={data.llm_outputs.map((o) => `${o.kind}\n${o.text}`).join("\n\n")} />}
          {data.validation_errors.length > 0 && <Raw title={t("tr.notes")} value={data.validation_errors} />}
        </div>
      </>
    );
  };

  return (
    <PageShell session={session} active="traces" title={data ? t("tr.title", { name: data.user_name }) : t("nav.traces")} back={{ to: "/ask/log", label: t("nav.traces") }}>
      {body()}
    </PageShell>
  );
}
