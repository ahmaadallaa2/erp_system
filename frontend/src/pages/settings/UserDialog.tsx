import { useCallback, useState } from "react";
import { CheckField, SelectField, TextField, useForm, type Errors } from "../../components/ui/form";
import { RecordDialog } from "../../components/ui/RecordDialog";
import { useToast } from "../../components/ui/Toast";
import { api } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { refList, type Branch } from "../../lib/refData";
import { updateSession, type Session, type SessionUser } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { DEFAULT_ROLE, ROLES, type AppUser, type UserType } from "./user";

/** Roles whose work covers one branch: without a branch their user sees nothing. */
const COMPANY_WIDE = new Set(["CompanyAdmin", "AccountingManager", "Auditor"]);

export function UserDialog({ session, user, onSaved, onClose }: { session: Session; user: AppUser | null; onSaved: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const { data: branches } = useRemote<Branch[]>(useCallback(() => refList("branches"), []), []);
  const [newPassword, setNewPassword] = useState(user === null);
  const self = user !== null && user.id === session.user?.id;
  const initial = {
    full_name: user?.full_name ?? "",
    email: user?.email ?? "",
    phone: user?.phone ?? "",
    job_title: user?.job_title ?? "",
    user_type: (user?.user_type ?? "employee") as UserType,
    branch: user?.branch ?? "",
    roles: user?.roles ?? ([] as string[]),
    is_active: user?.is_active ?? true,
    password: "",
  };
  const form = useForm(initial, (v) => {
    const e: Errors = {};
    if (!v.full_name.trim()) e.full_name = t("srv.required");
    if (!v.email.trim()) e.email = t("srv.required");
    if (newPassword && !v.password) e.password = t("srv.required");
    if (v.user_type === "branch_manager" && !v.branch) e.branch = t("srv.user.managerBranch");
    return e;
  });
  const { values: v, set, errors: e } = form;
  const fixedRole = DEFAULT_ROLE[v.user_type];
  const has = (role: string) => role === fixedRole || v.roles.includes(role);
  const wide = v.user_type === "company_admin" || v.user_type === "system_admin" || [...COMPANY_WIDE].some(has);

  const types: UserType[] = ["employee", "branch_manager", "company_admin"];
  // Only a system administrator meets this type here, and it cannot be given from this page.
  if (user?.user_type === "system_admin") types.push("system_admin");

  const save = async ({ password, ...values }: typeof initial) => {
    const body = {
      ...values,
      full_name: values.full_name.trim(),
      email: values.email.trim(),
      branch: values.branch || null,
      // A type that is no longer chosen takes its role with it.
      roles: values.roles.filter((r) => r === fixedRole || !(user && r === DEFAULT_ROLE[user.user_type] && user.user_type !== values.user_type)),
      ...(newPassword ? { password } : {}),
      ...(user ? {} : { company: session.user?.company_id }),
    };
    if (user) await api.patch<AppUser>(`/auth/users/${user.id}/`, body);
    else await api.post<AppUser>("/auth/users/", body);
    toast(t(user ? "ui.saved" : "ui.created", { name: body.full_name }));
    onSaved();
    // Changing the own roles changes this very page.
    if (self) api.get<SessionUser>("/auth/me/").then((me) => updateSession({ user: me }), () => {});
  };

  return (
    <RecordDialog title={user ? user.full_name || user.email : t("users.new")} form={form} onSave={save} onClose={onClose} size="lg">
      <TextField label={t("users.fullName")} required maxLength={255} value={v.full_name} error={e.full_name} onChange={(full_name) => set({ full_name })} />
      <TextField label={t("ui.email")} type="email" required value={v.email} error={e.email} hint={t("users.email.hint")} onChange={(email) => set({ email })} />
      <TextField label={t("users.job")} maxLength={100} value={v.job_title} error={e.job_title} onChange={(job_title) => set({ job_title })} />
      <TextField label={t("ui.phone")} type="tel" maxLength={20} value={v.phone} error={e.phone} onChange={(phone) => set({ phone })} />
      <SelectField label={t("users.type")} required disabled={self} value={v.user_type} error={e.user_type} hint={t("users.type.hint." + v.user_type)} options={types.map((x) => ({ value: x, label: t("role." + x) }))} onChange={(x) => set({ user_type: x as UserType })} />
      <SelectField label={t("ui.branch")} required={!wide} value={v.branch} error={e.branch} placeholder={t("users.branch.none")} hint={t(wide ? "users.branch.wide" : "users.branch.one")} options={branches.filter((b) => b.is_active || b.id === v.branch).map((b) => ({ value: b.id, label: b.name }))} onChange={(branch) => set({ branch })} />

      <fieldset className="roles fld--wide">
        <legend className="fld__label">{t("users.roles")}</legend>
        <p className="fld__hint">{t("users.roles.hint")}</p>
        <div className="roles__grid">
          {ROLES.map((role) => (
            <CheckField
              key={role}
              label={t("roles." + role)}
              hint={t("roles." + role + ".hint")}
              checked={has(role)}
              disabled={role === fixedRole}
              onChange={(on) => set({ roles: on ? [...v.roles, role] : v.roles.filter((r) => r !== role) })}
            />
          ))}
        </div>
        {e.roles && <p className="fld__error">{e.roles}</p>}
      </fieldset>

      {user && <CheckField wide label={t("users.password.reset")} hint={t("users.password.reset.hint")} checked={newPassword} onChange={(on) => { setNewPassword(on); set({ password: "" }); }} />}
      {newPassword && <TextField wide={user !== null} label={t(user ? "users.password.new" : "login.password")} type="password" autoComplete="new-password" required value={v.password} error={e.password} hint={t("users.password.hint")} onChange={(password) => set({ password })} />}
      {user && <CheckField wide label={t("users.active")} hint={t("users.active.hint")} disabled={self} checked={v.is_active} onChange={(is_active) => set({ is_active })} />}
    </RecordDialog>
  );
}
