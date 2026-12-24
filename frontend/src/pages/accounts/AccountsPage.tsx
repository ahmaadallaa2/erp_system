import { useCallback, useState } from "react";
import { Select } from "../../components/Select";
import { ActiveBadge } from "../../components/ui/badges";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { PageShell } from "../../components/ui/PageShell";
import { SearchBox } from "../../components/ui/SearchBox";
import { api } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import type { Account } from "../../lib/refData";
import type { Session } from "../../lib/session";
import { useListState, useWholeList } from "../../lib/useList";

interface ChartRow extends Account {
  depth: number;
}

/** The chart comes ordered by code; each account moves under its group. */
function tree(accounts: (Account & { parent: string | null })[]): ChartRow[] {
  const ids = new Set(accounts.map((a) => a.id));
  const walk = (parent: string | null, depth: number): ChartRow[] =>
    accounts.filter((a) => (a.parent && ids.has(a.parent) ? a.parent : null) === parent).flatMap((a) => [{ ...a, depth }, ...walk(a.id, depth + 1)]);
  return walk(null, 0);
}

const TYPES = ["asset", "liability", "equity", "income", "expense"] as const;
const load = async () => tree(await api.get<(Account & { parent: string | null })[]>("/accounting/accounts/?all=true"));
const textOf = (a: ChartRow) => a.code + " " + a.name;

/** The chart of accounts, as a tree. Accounts are set up in the admin site, so this page only reads. */
export function AccountsPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const list = useListState();
  const [type, setType] = useState("");
  const keep = useCallback((a: ChartRow) => !type || a.account_type === type, [type]);
  const data = useWholeList<ChartRow>(load, textOf, keep, list);

  const columns: Column<ChartRow>[] = [
    {
      key: "name",
      header: t("acc.c.name"),
      // The indent shows the group; a search leaves groups out, so it is flat then.
      cell: (a) => <span style={{ paddingInlineStart: list.query ? 0 : a.depth * 24 }} className={a.is_postable ? "" : "group-name"}><bdi>{a.name}</bdi></span>,
    },
    { key: "code", header: t("acc.c.code"), width: 140, cell: (a) => <span className="num">{a.code}</span> },
    { key: "type", header: t("inv.c.type"), width: 180, cell: (a) => t("coa.t." + a.account_type) },
    { key: "side", header: t("coa.side"), width: 150, cell: (a) => t(a.normal_balance === "debit" ? "acc.c.debit" : "acc.c.credit") },
    { key: "use", header: t("coa.use"), width: 200, cell: (a) => t(a.is_postable ? "coa.postable" : "coa.group") },
    { key: "active", header: t("sales.c.status"), width: 130, cell: (a) => <ActiveBadge active={a.is_active} /> },
  ];

  return (
    <PageShell session={session} active="accounts" title={t("nav.accounts")}>
      <p className="sales-intro__sub">{t("coa.sub")}</p>
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t("coa.search")} />
        <Select value={type} label={t("inv.type")} options={[{ value: "", label: t("sales.all") }, ...TYPES.map((x) => ({ value: x, label: t("coa.t." + x) }))]} onChange={(x) => { setType(x); list.setPage(1); }} />
      </div>
      <DataTable
        {...data}
        label={t("nav.accounts")}
        columns={columns}
        rowKey={(a) => a.id}
        page={list.page}
        onPage={list.setPage}
        retry={data.reload}
        filtered={list.query !== "" || type !== ""}
        onClear={() => { list.setQuery(""); setType(""); }}
        empty={{ title: t("coa.empty.title"), body: t("coa.empty.body") }}
      />
    </PageShell>
  );
}
