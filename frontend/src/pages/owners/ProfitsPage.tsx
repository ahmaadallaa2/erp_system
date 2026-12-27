import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Select } from "../../components/Select";
import { nextSort, type SortState } from "../../components/SortHeader";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { PageShell } from "../../components/ui/PageShell";
import { can } from "../../lib/access";
import { decimalText } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { useListState, usePagedList } from "../../lib/useList";
import { PlusIcon } from "../invoices/components/icons";
import { isoDateText } from "../invoices/lib/data";
import { OwnBadge } from "./OwnBadge";
import { at, PROFITS, type Distribution } from "./owner";

type Row = Pick<Distribution, "id" | "number" | "status" | "date" | "period_start" | "period_end" | "net_profit" | "amount">;

export function ProfitsPage({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  const [url, setUrl] = useSearchParams();
  const status = url.get("status") ?? "";
  const list = useListState();
  const [sort, setSort] = useState<SortState<string>>({ key: "date", dir: "desc" });
  const params = useMemo(() => ({ status: status || undefined, ordering: (sort.dir === "desc" ? "-" : "") + sort.key }), [status, sort]);
  const data = usePagedList<Row>(at(PROFITS), params, list);
  const cur = currencyLabel(t);
  const pick = (value: string) => {
    setUrl(value ? { status: value } : {}, { replace: true });
    list.setPage(1);
  };
  const columns: Column<Row>[] = [
    { key: "no", header: t("own.no"), width: 140, sort: "number", cell: (d) => <Link className="row-link" to={`${PROFITS}/${d.id}`}><span className="num">{d.number}</span></Link> },
    { key: "date", header: t("own.day"), width: 160, sort: "date", cell: (d) => isoDateText(d.date, lang) },
    { key: "period", header: t("own.period"), cell: (d) => t("own.span", { from: isoDateText(d.period_start, lang), to: isoDateText(d.period_end, lang) }) },
    { key: "net", header: `${t("own.netProfit")} (${cur})`, width: 190, end: true, cell: (d) => <span className="num">{decimalText(d.net_profit)}</span> },
    { key: "amount", header: `${t("own.amount")} (${cur})`, width: 190, end: true, sort: "amount", cell: (d) => <strong className="num">{decimalText(d.amount)}</strong> },
    { key: "status", header: t("sales.c.status"), width: 170, cell: (d) => <OwnBadge status={d.status} /> },
  ];
  const add = can(session.user, "owners.distribution.create") && <Link className="btn btn--primary btn--new" to={PROFITS + "/new"}><PlusIcon />{t("own.divide")}</Link>;
  return (
    <PageShell session={session} active="profitSplit" title={t("nav.owners.profits")}>
      <div className="sales-intro">
        <p className="sales-intro__sub">{t("own.profits.sub")}</p>
        {add}
      </div>
      <div className="sales-filters">
        <Select value={status} label={t("inv.status")} options={[{ value: "", label: t("sales.all") }, { value: "draft", label: t("own.waits") }, { value: "approved", label: t("own.approved") }, { value: "cancelled", label: t("status.v.cancelled") }]} onChange={pick} />
      </div>
      <DataTable
        {...data} label={t("nav.owners.profits")} columns={columns} rowKey={(d) => d.id} page={list.page} onPage={list.setPage} retry={data.reload}
        filtered={status !== ""} onClear={() => pick("")} empty={{ title: t("own.profits.empty"), body: t("own.profits.empty.body"), action: add }}
        sort={sort} onSort={(key) => { setSort((s) => nextSort(s, key, key === "number" ? "asc" : "desc")); list.setPage(1); }}
      />
    </PageShell>
  );
}
