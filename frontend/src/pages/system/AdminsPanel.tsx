import { useCallback, useState } from "react";
import { ActiveBadge } from "../../components/ui/badges";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { DeleteDialog } from "../../components/ui/DeleteDialog";
import { CheckField, TextField, useForm, type Errors } from "../../components/ui/form";
import { RecordDialog } from "../../components/ui/RecordDialog";
import { RowActions } from "../../components/ui/RowActions";
import { SearchBox } from "../../components/ui/SearchBox";
import { useToast } from "../../components/ui/Toast";
import { api } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { useListState, useWholeList } from "../../lib/useList";
import { PlusIcon } from "../invoices/components/icons";
import type { AppUser } from "../settings/user";
import { loadAdmins } from "./system";

const textOf = (u: AppUser) => [u.full_name, u.email, u.phone].join(" ");
const every = () => true;
const nameOf = (u: AppUser) => u.full_name || u.email;

/** Who runs the whole system, or with `company` who runs that company. The other users are in the settings of each company. */
export function AdminsPanel({ session, company }: { session: Session; company?: string }) {
  const { t } = useI18n();
  const list = useListState();
  const data = useWholeList<AppUser>(useCallback(() => loadAdmins(company), [company]), textOf, every, list);
  const [open, setOpen] = useState<{ user: AppUser | null } | null>(null);
  const [closing, setClosing] = useState<AppUser | null>(null);
  const kind = company ? "company" : "system";
  const add = <button type="button" className="btn btn--primary btn--new" onClick={() => setOpen({ user: null })}><PlusIcon />{t(`sys.admin.${kind}.add`)}</button>;

  const columns: Column<AppUser>[] = [
    { key: "name", header: t("ui.name"), text: nameOf, cell: (u) => <button type="button" className="row-link" onClick={() => setOpen({ user: u })}>{nameOf(u)}</button> },
    { key: "email", header: t("ui.email"), cell: (u) => <span className="num">{u.email}</span> },
    { key: "active", header: t("sales.c.status"), width: 130, cell: (u) => <ActiveBadge active={u.is_active} /> },
  ];

  return (
    <>
      <p className="tab-note">{t(`sys.admin.${kind}.hint`)}</p>
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t("users.search")} />
        <span className="sales-filters__end">{add}</span>
      </div>
      <DataTable
        {...data}
        label={t(company ? "sys.co.admins" : "sys.tab.admins")}
        columns={columns}
        rowKey={(u) => u.id}
        page={list.page}
        onPage={list.setPage}
        retry={data.reload}
        filtered={list.query !== ""}
        onClear={() => list.setQuery("")}
        empty={{ title: t("sys.admin.empty.title"), body: t("sys.admin.empty.body"), action: add }}
        // The server refuses closing the own account, so the button is not offered.
        actions={(u) => <RowActions name={nameOf(u)} onEdit={() => setOpen({ user: u })} onDelete={u.is_active && u.id !== session.user?.id ? () => setClosing(u) : undefined} closeLabel={t("users.close")} />}
      />
      {open && <AdminDialog user={open.user} company={company} self={open.user?.id === session.user?.id} onSaved={() => void data.reload()} onClose={() => setOpen(null)} />}
      {closing && (
        <DeleteDialog
          path={`/auth/users/${closing.id}/`}
          name={nameOf(closing)}
          title={t("users.close.title", { name: nameOf(closing) })}
          body={t("users.close.body")}
          confirmLabel={t("users.close")}
          doneText={t("users.closed", { name: nameOf(closing) })}
          onDone={() => void data.reload()}
          onClose={() => setClosing(null)}
        />
      )}
    </>
  );
}

function AdminDialog({ user, company, self, onSaved, onClose }: { user: AppUser | null; company?: string; self: boolean; onSaved: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [newPassword, setNewPassword] = useState(user === null);
  const form = useForm({ full_name: user?.full_name ?? "", email: user?.email ?? "", phone: user?.phone ?? "", is_active: user?.is_active ?? true, password: "" }, (v) => {
    const e: Errors = {};
    if (!v.full_name.trim()) e.full_name = t("srv.required");
    if (!v.email.trim()) e.email = t("srv.required");
    if (newPassword && !v.password) e.password = t("srv.required");
    return e;
  });
  const { values: v, set, errors: e } = form;
  return (
    <RecordDialog
      title={user ? nameOf(user) : t(`sys.admin.${company ? "company" : "system"}.add`)}
      form={form}
      onSave={async ({ password, ...values }) => {
        const body = { ...values, ...(newPassword ? { password } : {}) };
        if (user) await api.patch(`/auth/users/${user.id}/`, body);
        else await api.post("/auth/users/", { ...body, ...(company ? { user_type: "company_admin", company } : { user_type: "system_admin" }) });
        toast(t(user ? "ui.saved" : "ui.created", { name: values.full_name.trim() }));
        onSaved();
      }}
      onClose={onClose}
    >
      <TextField label={t("users.fullName")} required maxLength={255} value={v.full_name} error={e.full_name} onChange={(full_name) => set({ full_name })} />
      <TextField label={t("ui.phone")} type="tel" maxLength={20} value={v.phone} error={e.phone} onChange={(phone) => set({ phone })} />
      <TextField wide label={t("ui.email")} type="email" required value={v.email} error={e.email} hint={t("users.email.hint")} onChange={(email) => set({ email })} />
      {/* The own password is changed in the profile, which asks for the old one. */}
      {user && !self && <CheckField wide label={t("users.password.reset")} hint={t("users.password.reset.hint")} checked={newPassword} onChange={(on) => { setNewPassword(on); set({ password: "" }); }} />}
      {newPassword && <TextField wide label={t(user ? "users.password.new" : "login.password")} type="password" autoComplete="new-password" required value={v.password} error={e.password} hint={t("users.password.hint")} onChange={(password) => set({ password })} />}
      {user && <CheckField wide label={t("users.active")} hint={t("users.active.hint")} disabled={self} checked={v.is_active} onChange={(is_active) => set({ is_active })} />}
    </RecordDialog>
  );
}
