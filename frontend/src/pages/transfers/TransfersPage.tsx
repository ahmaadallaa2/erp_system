import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { nextSort, type SortState } from "../../components/SortHeader";
import { TabList, tabPanelId } from "../../components/TabList";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { PageShell } from "../../components/ui/PageShell";
import { SearchBox } from "../../components/ui/SearchBox";
import { can } from "../../lib/access";
import { dayText } from "../../lib/dates";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { useListState, usePagedList } from "../../lib/useList";
import { PlusIcon } from "../invoices/components/icons";
import { TRANSFERS, TRANSFERS_PATH, type TransferRow } from "./transfer";
import { TransferBadge } from "./TransferBadge";

const TABS = ["all", "waiting", "pending", "approved", "rejected"] as const;

/** Requests to move stock: those of the branch, and those that wait for this user. */
export function TransfersPage({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  const [url, setUrl] = useSearchParams();
  const list = useListState(url.get("q") ?? "");
  const tab = TABS.find((x) => x === url.get("tab")) ?? "all";
  const [sort, setSort] = useState<SortState<string>>({ key: "created_at", dir: "desc" });
  const params = useMemo(
    () => ({ status: tab === "all" || tab === "waiting" ? undefined : tab, waiting: tab === "waiting" ? "true" : undefined, ordering: (sort.dir === "desc" ? "-" : "") + sort.key }),
    [tab, sort]
  );
  const data = usePagedList<TransferRow>(TRANSFERS_PATH, params, list);
  const show = (id: string) => {
    list.setPage(1);
    setUrl(id === "all" ? {} : { tab: id }, { replace: true });
  };

  const columns: Column<TransferRow>[] = [
    { key: "no", header: t("trq.no"), width: 150, sort: "number", cell: (r) => <Link className="row-link" to={`${TRANSFERS}/${r.id}`}><span className="num">{r.number}</span></Link> },
    { key: "date", header: t("sales.c.date"), width: 150, sort: "created_at", cell: (r) => dayText(r.created_at, lang) },
    { key: "from", header: t("stx.source.TRANSFER"), text: (r) => r.source_name, cell: (r) => r.source_name },
    { key: "to", header: t("stx.destination"), text: (r) => r.destination_name, cell: (r) => r.destination_name },
    { key: "by", header: t("trq.by"), width: 190, text: (r) => r.requested_by_name, cell: (r) => r.requested_by_name },
    { key: "status", header: t("sales.c.status"), width: 160, cell: (r) => <TransferBadge status={r.status} /> },
  ];
  const add = can(session.user, "inventory.transfer_request.create") && <Link className="btn btn--primary btn--new" to={TRANSFERS + "/new"}><PlusIcon />{t("trq.new")}</Link>;

  return (
    <PageShell session={session} active="transfers" title={t("nav.transfers")}>
      <div className="sales-intro">
        <p className="sales-intro__sub">{t("trq.sub")}</p>
        {add}
      </div>
      <div className="sales-tabs">
        <TabList id="transfers" label={t("sales.c.status")} tabs={TABS.map((id) => ({ id, label: t("trq.tab." + id) }))} value={tab} onChange={show} />
      </div>
      <div className="sales-filters"><SearchBox value={list.query} onChange={list.setQuery} label={t("trq.search")} /></div>
      <div role="tabpanel" id={tabPanelId("transfers")} aria-labelledby={"transfers-tab-" + tab}>
        <DataTable
          {...data}
          label={t("nav.transfers")}
          columns={columns}
          rowKey={(r) => r.id}
          page={list.page}
          onPage={list.setPage}
          retry={data.reload}
          filtered={list.query !== "" || tab !== "all"}
          onClear={() => { list.setQuery(""); show("all"); }}
          empty={{ title: t("trq.empty.title"), body: t("trq.empty.body"), action: add }}
          sort={sort}
          onSort={(key) => { setSort((s) => nextSort(s, key, key === "created_at" ? "desc" : "asc")); list.setPage(1); }}
        />
      </div>
    </PageShell>
  );
}
