import { useCallback, useState } from "react";
import { Select } from "../../components/Select";
import { ActiveBadge } from "../../components/ui/badges";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { PageShell } from "../../components/ui/PageShell";
import { SearchBox } from "../../components/ui/SearchBox";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { useFilter } from "../../lib/filters";
import { useI18n } from "../../lib/i18n";
import { forget, type Account } from "../../lib/refData";
import type { Session } from "../../lib/session";
import { useListState, useWholeList } from "../../lib/useList";
import { PlusIcon } from "../invoices/components/icons";
import { useCenters } from "../../components/documents/CenterField";
import { AccountDialog } from "./AccountDialog";

interface ChartRow extends Account {
  parent: string | null;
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

/** The chart of accounts, as a tree. Whoever runs the books adds accounts under its groups and renames them. */
export function AccountsPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const centers = useCenters(session);
  const list = useListState();
  const [type, setType] = useFilter("type");
  const keep = useCallback((a: ChartRow) => !type || a.account_type === type, [type]);
  const data = useWholeList<ChartRow>(load, textOf, keep, list);

  const [open, setOpen] = useState<ChartRow | "new" | null>(null);
  const canEdit = can(session.user, "accounting.account.edit");
  const groups = data.all.filter((a) => !a.is_postable);

  const columns: Column<ChartRow>[] = [
    {
      key: "name",
      header: t("acc.c.name"),
      // The indent shows the group; a search leaves groups out, so it is flat then.
      cell: (a) => <span style={{ paddingInlineStart: list.query ? 0 : a.depth * 24 }} className={a.is_postable ? "" : "group-name"}>{canEdit ? <button type="button" className="row-link" onClick={() => setOpen(a)}><bdi>{a.name}</bdi></button> : <bdi>{a.name}</bdi>}</span>,
    },
    { key: "code", header: t("acc.c.code"), width: 140, cell: (a) => <span className="num">{a.code}</span> },
    { key: "type", header: t("inv.c.type"), width: 180, cell: (a) => t("coa.t." + a.account_type) },
    { key: "side", header: t("coa.side"), width: 150, cell: (a) => t(a.normal_balance === "debit" ? "acc.c.debit" : "acc.c.credit") },
    { key: "use", header: t("coa.use"), width: 200, cell: (a) => t(a.is_postable ? "coa.postable" : "coa.group") },
    { key: "center", header: t("cc.require"), width: 200, extra: true, cell: (a) => t(a.requires_cost_center ? "cc.yes" : "cc.no") },
    { key: "active", header: t("sales.c.status"), width: 130, cell: (a) => <ActiveBadge active={a.is_active} /> },
  ];

  return (
    <PageShell session={session} active="accounts" title={t("nav.accounts")}>
      <div className="sales-intro">
        <p className="sales-intro__sub">{t("coa.sub")}</p>
        {can(session.user, "accounting.account.create") && groups.length > 0 && <button type="button" className="btn btn--primary btn--new" onClick={() => setOpen("new")}><PlusIcon />{t("coa.new")}</button>}
      </div>
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t("coa.search")} />
        <Select value={type} label={t("inv.type")} options={[{ value: "", label: t("sales.all") }, ...TYPES.map((x) => ({ value: x, label: t("coa.t." + x) }))]} onChange={(x) => { setType(x); }} />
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
      {open && <AccountDialog account={open === "new" ? null : open} groups={groups} centers={centers} onSaved={() => { forget("accounts"); void data.reload(); }} onClose={() => setOpen(null)} />}
    </PageShell>
  );
}
