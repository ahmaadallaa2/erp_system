import { useCallback, useState } from "react";
import { Select } from "../../components/Select";
import { ActiveBadge, orBlank } from "../../components/ui/badges";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { DeleteDialog } from "../../components/ui/DeleteDialog";
import { RowActions } from "../../components/ui/RowActions";
import { SearchBox } from "../../components/ui/SearchBox";
import { useFilter } from "../../lib/filters";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { useListState, useWholeList } from "../../lib/useList";
import { PlusIcon } from "../invoices/components/icons";
import { UserDialog } from "./UserDialog";
import { ROLES, loadUsers, type AppUser } from "./user";

const textOf = (u: AppUser) => [u.full_name, u.email, u.job_title, u.phone].join(" ");

export function UsersPanel({ session }: { session: Session }) {
  const { t } = useI18n();
  const list = useListState();
  const [role, setRole] = useFilter("role");
  const [active, setActive] = useFilter("active", "true");
  const keep = useCallback((u: AppUser) => (!role || (role === "none" ? u.roles.length === 0 : u.roles.includes(role))) && (!active || String(u.is_active) === active), [role, active]);
  const data = useWholeList<AppUser>(loadUsers, textOf, keep, list);
  const [open, setOpen] = useState<{ user: AppUser | null } | null>(null);
  const [closing, setClosing] = useState<AppUser | null>(null);

  const columns: Column<AppUser>[] = [
    {
      key: "name",
      header: t("ui.name"),
      out: (u) => u.full_name || u.email,
      cell: (u) => (
        <span className="two-lines">
          <button type="button" className="row-link" onClick={() => setOpen({ user: u })}><bdi>{u.full_name || u.email}</bdi></button>
          <span className="two-lines__sub num">{u.email}</span>
        </span>
      ),
    },
    { key: "email", header: t("ui.email"), extra: true, cell: (u) => u.email },
    { key: "type", header: t("users.type"), width: 130, cell: (u) => t("role." + u.user_type) },
    { key: "roles", header: t("users.roles"), width: 300, out: (u) => u.roles.map((r) => t("roles." + r)).join(t("ui.comma")), cell: (u) => (u.roles.length ? <span className="tags">{u.roles.map((r) => <span className="tag" key={r}>{t("roles." + r)}</span>)}</span> : <span className="warn-text">{t("users.noRoles")}</span>) },
    { key: "branch", header: t("ui.branch"), width: 160, text: (u) => u.branch_name ?? "", cell: (u) => orBlank(u.branch_name) },
    { key: "active", header: t("sales.c.status"), width: 130, cell: (u) => <ActiveBadge active={u.is_active} /> },
  ];

  return (
    <>
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t("users.search")} />
        <Select value={role} label={t("users.role") + ":"} options={[{ value: "", label: t("sales.all") }, { value: "none", label: t("users.noRoles") }, ...ROLES.map((r) => ({ value: r, label: t("roles." + r) }))]} onChange={(r) => { setRole(r); }} />
        <Select value={active} label={t("inv.status")} options={[{ value: "true", label: t("ui.active") }, { value: "false", label: t("ui.inactive") }, { value: "", label: t("sales.all") }]} onChange={(a) => { setActive(a); }} />
        <span className="sales-filters__end">
          <button type="button" className="btn btn--primary btn--new" onClick={() => setOpen({ user: null })}><PlusIcon />{t("users.add")}</button>
        </span>
      </div>
      <DataTable
        {...data}
        label={t("settings.tab.users")}
        columns={columns}
        rowKey={(u) => u.id}
        page={list.page}
        onPage={list.setPage}
        retry={data.reload}
        filtered={list.query !== "" || role !== "" || active !== ""}
        onClear={() => { list.setQuery(""); setRole(""); setActive(""); }}
        empty={{ title: t("users.empty.title"), body: t("users.empty.body") }}
        // The server refuses closing the own account, so the button is not offered.
        actions={(u) => <RowActions name={u.full_name || u.email} onEdit={() => setOpen({ user: u })} onDelete={u.is_active && u.id !== session.user?.id ? () => setClosing(u) : undefined} closeLabel={t("users.close")} />}
      />
      {open && <UserDialog session={session} user={open.user} onSaved={() => void data.reload()} onClose={() => setOpen(null)} />}
      {closing && (
        <DeleteDialog
          path={`/auth/users/${closing.id}/`}
          name={closing.full_name || closing.email}
          title={t("users.close.title", { name: closing.full_name || closing.email })}
          body={t("users.close.body")}
          confirmLabel={t("users.close")}
          doneText={t("users.closed", { name: closing.full_name || closing.email })}
          onDone={() => void data.reload()}
          onClose={() => setClosing(null)}
        />
      )}
    </>
  );
}
