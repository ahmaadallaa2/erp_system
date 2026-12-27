import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Select } from "../../components/Select";
import { nextSort, type SortState } from "../../components/SortHeader";
import { orBlank } from "../../components/ui/badges";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { PageShell } from "../../components/ui/PageShell";
import { SearchBox } from "../../components/ui/SearchBox";
import { can } from "../../lib/access";
import { decimalText } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { useListState, usePagedList } from "../../lib/useList";
import { PlusIcon } from "../invoices/components/icons";
import { isoDateText } from "../invoices/lib/data";
import { OwnBadge } from "./OwnBadge";
import { at, MOVES, type Movement } from "./owner";

/** Money between the company and its owners. */
export function MovesPage({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  const [url, setUrl] = useSearchParams();
  const status = url.get("status") ?? "";
  const list = useListState();
  const [sort, setSort] = useState<SortState<string>>({ key: "date", dir: "desc" });
  const params = useMemo(() => ({ status: status || undefined, ordering: (sort.dir === "desc" ? "-" : "") + sort.key }), [status, sort]);
  const data = usePagedList<Movement>(at(MOVES), params, list);
  const pick = (value: string) => {
    setUrl(value ? { status: value } : {}, { replace: true });
    list.setPage(1);
  };

  const columns: Column<Movement>[] = [
    { key: "no", header: t("own.no"), width: 140, sort: "number", cell: (m) => <Link className="row-link" to={`${MOVES}/${m.id}`}><span className="num">{m.number}</span></Link> },
    { key: "date", header: t("sales.c.date"), width: 150, sort: "date", cell: (m) => isoDateText(m.date, lang) },
    { key: "owner", header: t("own.owner"), sort: "owner", text: (m) => m.owner_name, cell: (m) => <bdi>{m.owner_name}</bdi> },
    { key: "kind", header: t("own.kind"), width: 210, cell: (m) => t("own.k." + m.kind) },
    { key: "notes", header: t("ui.notes"), text: (m) => m.notes, cell: (m) => orBlank(m.notes) },
    { key: "amount", header: `${t("pay.amount")} (${currencyLabel(t)})`, width: 160, end: true, sort: "amount", cell: (m) => <span className="num">{decimalText(m.amount)}</span> },
    { key: "status", header: t("sales.c.status"), width: 170, cell: (m) => <OwnBadge status={m.status} /> },
  ];
  const add = can(session.user, "owners.movement.create") && <Link className="btn btn--primary btn--new" to={MOVES + "/new"}><PlusIcon />{t("own.move.new")}</Link>;

  return (
    <PageShell session={session} active="ownerMoves" title={t("nav.owners.moves")}>
      <div className="sales-intro">
        <p className="sales-intro__sub">{t("own.moves.sub")}</p>
        {add}
      </div>
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t("own.moves.search")} />
        <Select value={status} label={t("inv.status")} options={[{ value: "", label: t("sales.all") }, { value: "draft", label: t("own.waits") }, { value: "posted", label: t("status.v.posted") }, { value: "cancelled", label: t("status.v.cancelled") }]} onChange={pick} />
      </div>
      <DataTable
        {...data}
        label={t("nav.owners.moves")}
        columns={columns}
        rowKey={(m) => m.id}
        page={list.page}
        onPage={list.setPage}
        retry={data.reload}
        filtered={list.query !== "" || status !== ""}
        onClear={() => { list.setQuery(""); pick(""); }}
        empty={{ title: t("own.moves.empty"), body: t("own.moves.empty.body"), action: add }}
        sort={sort}
        onSort={(key) => { setSort((s) => nextSort(s, key, key === "date" || key === "amount" ? "desc" : "asc")); list.setPage(1); }}
      />
    </PageShell>
  );
}
