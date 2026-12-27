import { useMemo } from "react";
import { Link } from "react-router";
import { Select } from "../../components/Select";
import { orBlank } from "../../components/ui/badges";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { DateRange, NO_RANGE } from "../../components/ui/DateRange";
import { PageShell } from "../../components/ui/PageShell";
import { momentText } from "../../lib/dates";
import { useFilter, useRange } from "../../lib/filters";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { useListState, usePagedList } from "../../lib/useList";
import { OutcomeBadge } from "./OutcomeBadge";
import { OUTCOMES, type TraceRow } from "./trace";

/** Every question asked in the company, newest first (FR-25). For whoever checks the answers; nothing here can be changed. */
export function TracesPage({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  const list = useListState();
  const [outcome, setOutcome] = useFilter("outcome");
  const [range, setRange] = useRange();
  const params = useMemo(() => ({ outcome: outcome || undefined, start_date: range.from || undefined, end_date: range.to || undefined }), [outcome, range]);
  const data = usePagedList<TraceRow>("/analytics/traces/", params, list);

  const columns: Column<TraceRow>[] = [
    { key: "question", header: t("tr.c.question"), text: (r) => r.question, cell: (r) => <Link className="row-link" to={"/ask/log/" + r.id}>{r.question}</Link> },
    { key: "user", header: t("tr.c.user"), width: 170, text: (r) => r.user_name, cell: (r) => r.user_name },
    { key: "when", header: t("tr.c.when"), width: 200, cell: (r) => momentText(r.created_at, lang) },
    { key: "outcome", header: t("tr.c.outcome"), width: 150, cell: (r) => <OutcomeBadge outcome={r.outcome} /> },
    { key: "text", header: t("tr.c.text"), width: 120, cell: (r) => orBlank(r.outcome === "answered" && r.explanation_source ? t("tr.src." + r.explanation_source) : null) },
    { key: "took", header: t("tr.c.took"), width: 110, end: true, cell: (r) => t("tr.seconds", { n: ((r.timings.total ?? 0) / 1000).toFixed(1) }) },
  ];

  return (
    <PageShell session={session} active="traces" title={t("nav.traces")}>
      <p className="sales-intro__sub">{t("tr.sub")}</p>
      <div className="sales-filters">
        <Select value={outcome} label={t("tr.c.outcome") + ":"} options={[{ value: "", label: t("sales.all") }, ...OUTCOMES.map((x) => ({ value: x, label: t("tr.o." + x) }))]} onChange={(v) => { setOutcome(v); }} />
        <DateRange value={range} onChange={(r) => { setRange(r); }} />
      </div>
      <DataTable
        {...data}
        label={t("nav.traces")}
        columns={columns}
        rowKey={(r) => r.id}
        page={list.page}
        onPage={list.setPage}
        retry={data.reload}
        filtered={outcome !== "" || range.from !== "" || range.to !== ""}
        onClear={() => { setOutcome(""); setRange(NO_RANGE); }}
        empty={{ title: t("tr.empty.title"), body: t("tr.empty.body") }}
      />
    </PageShell>
  );
}
