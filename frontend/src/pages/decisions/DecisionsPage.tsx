import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { nextSort, type SortState } from "../../components/SortHeader";
import { TabList, tabPanelId } from "../../components/TabList";
import { orBlank } from "../../components/ui/badges";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { PageShell } from "../../components/ui/PageShell";
import { SearchBox } from "../../components/ui/SearchBox";
import { decimalText } from "../../lib/decimal";
import { momentText } from "../../lib/dates";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { useListState, usePagedList } from "../../lib/useList";
import { PlusIcon } from "../invoices/components/icons";
import { isoDateText } from "../invoices/lib/data";
import { DECISIONS_PATH } from "./api";
import { DecisionBadge, NotAvailable, PreviewNote } from "./components/parts";
import type { DecisionRow } from "./contract";

const TABS = ["all", "open", "accepted", "edited", "rejected"] as const;

/** The purchase decisions, open and taken. */
export function DecisionsPage({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  const [url, setUrl] = useSearchParams();
  const list = useListState();
  const tab = TABS.find((x) => x === url.get("tab")) ?? "all";
  const [sort, setSort] = useState<SortState<string>>({ key: "created_at", dir: "desc" });
  const params = useMemo(() => ({ status: tab === "all" ? undefined : tab, ordering: (sort.dir === "desc" ? "-" : "") + sort.key }), [tab, sort]);
  const data = usePagedList<DecisionRow>(DECISIONS_PATH, params, list);
  const show = (id: string) => {
    list.setPage(1);
    setUrl(id === "all" ? {} : { tab: id }, { replace: true });
  };

  const [sample, setSample] = useState<DecisionRow[] | null>(null);
  const preview = url.get("preview");
  useEffect(() => {
    if (import.meta.env.DEV && preview === "list") void import("./fixtures").then((f) => setSample(f.sampleRows(lang)));
  }, [preview, lang]);

  const columns: Column<DecisionRow>[] = [
    { key: "no", header: t("dec.c.number"), width: 170, cell: (d) => <Link className="row-link" to={"/decisions/" + d.id + (sample ? "?preview=" + (d.status === "awaiting_own_plan" ? "awaiting" : d.status) : "")}><span className="num">{d.number}</span></Link> },
    { key: "status", header: t("dec.c.status"), width: 180, cell: (d) => <DecisionBadge status={d.status} /> },
    { key: "budget", header: `${t("dec.c.budget")} (${currencyLabel(t)})`, width: 150, end: true, sort: "budget", cell: (d) => <span className="num">{decimalText(d.budget)}</span> },
    { key: "warehouse", header: t("dec.c.warehouse"), width: 180, text: (d) => d.warehouse_name, cell: (d) => d.warehouse_name },
    { key: "created", header: t("dec.c.created"), width: 190, sort: "created_at", cell: (d) => momentText(d.created_at, lang) },
    { key: "end", header: t("dec.c.until"), width: 140, cell: (d) => isoDateText(d.end_date, lang) },
    { key: "by", header: t("dec.c.decidedBy"), width: 180, text: (d) => d.decided_by_name ?? "", cell: (d) => orBlank(d.decided_by_name) },
  ];
  const add = <Link className="btn btn--primary btn--new" to="/decisions/new"><PlusIcon />{t("dec.new")}</Link>;
  const off = !sample && data.status === "error" && data.missing;

  return (
    <PageShell session={session} active="decisions" title={t("nav.decisions")}>
      {sample && <PreviewNote />}
      <div className="sales-intro">
        <p className="sales-intro__sub">{t("dec.sub")}</p>
        {!off && add}
      </div>
      {off ? <NotAvailable retry={() => void data.reload()} /> : (
        <>
          <div className="sales-tabs">
            <TabList id="decisions" label={t("dec.c.status")} tabs={TABS.map((id) => ({ id, label: t("dec.tab." + id) }))} value={tab} onChange={show} />
          </div>
          <div className="sales-filters"><SearchBox value={list.query} onChange={list.setQuery} label={t("dec.search")} /></div>
          <div role="tabpanel" id={tabPanelId("decisions")} aria-labelledby={"decisions-tab-" + tab}>
            <DataTable
              {...data}
              {...(sample ? { rows: sample, total: sample.length, status: "ready" as const } : {})}
              label={t("nav.decisions")}
              columns={columns}
              rowKey={(d) => d.number + d.id}
              page={list.page}
              onPage={list.setPage}
              retry={data.reload}
              filtered={list.query !== "" || tab !== "all"}
              onClear={() => { list.setQuery(""); show("all"); }}
              empty={{ title: t("dec.empty.title"), body: t("dec.empty.body"), action: add }}
              sort={sort}
              onSort={(key) => { setSort((s) => nextSort(s, key, "desc")); list.setPage(1); }}
            />
          </div>
        </>
      )}
    </PageShell>
  );
}
