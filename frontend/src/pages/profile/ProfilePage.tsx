import { Submit } from "../../components/ui/Dialog";
import { FormAlert, TextField, useForm, type Errors } from "../../components/ui/form";
import { PageShell } from "../../components/ui/PageShell";
import { useToast } from "../../components/ui/Toast";
import { orBlank } from "../../components/ui/badges";
import { seesWholeCompany } from "../../lib/access";
import { api } from "../../lib/api";
import { loadContext, NO_CONTEXT, type Context } from "../../lib/context";
import { useI18n } from "../../lib/i18n";
import { updateSession, type Session, type SessionUser } from "../../lib/session";
import { setTheme, THEMES, useTheme } from "../../lib/theme";
import { useRemote } from "../../lib/useRemote";

/** The signed-in user: who they are here, their name and phone, and their password. */
export function ProfilePage({ session }: { session: Session }) {
  const { t } = useI18n();
  const user = session.user ?? {};
  const { data: context } = useRemote<Context>(loadContext, NO_CONTEXT);
  const roles = user.roles ?? [];

  return (
    <PageShell session={session} active="profile" title={t("nav.profile")}>
      <div className="panel panel--first">
        <h2 className="panel__title">{t("profile.account")}</h2>
        <dl className="detail">
          <div><dt>{t("ui.email")}</dt><dd><span className="num">{user.email}</span></dd></div>
          <div><dt>{t("company.name")}</dt><dd>{orBlank(context.company && <bdi>{context.company.name}</bdi>)}</dd></div>
          <div><dt>{t("ui.branch")}</dt><dd>{context.branch ? <bdi>{context.branch.name}</bdi> : t(seesWholeCompany(session) ? "branch.all" : "branch.none")}</dd></div>
          <div><dt>{t("users.type")}</dt><dd>{user.user_type ? t("role." + user.user_type) : orBlank("")}</dd></div>
          {user.job_title && <div><dt>{t("users.job")}</dt><dd><bdi>{user.job_title}</bdi></dd></div>}
        </dl>
        <h3 className="fld__label detail__notes">{t("users.roles")}</h3>
        {roles.length ? (
          <ul className="role-list">{roles.map((r) => <li key={r}><strong>{t("roles." + r)}</strong> <span>{t(`roles.${r}.hint`)}</span></li>)}</ul>
        ) : (
          <p className="fld__hint">{t(user.user_type === "company_admin" || user.user_type === "system_admin" ? "profile.adminRoles" : "users.noRoles")}</p>
        )}
        <p className="fld__hint detail__notes">{t("profile.changes")}</p>
      </div>
      <DetailsForm user={user} />
      <ThemeChoice />
      <PasswordForm />
    </PageShell>
  );
}

function ThemeChoice() {
  const { t } = useI18n();
  const { theme } = useTheme();
  return (
    <fieldset className="panel theme-choice">
      <legend className="panel__title">{t("theme.title")}</legend>
      <div className="chips-row">
        {THEMES.map((x) => (
          <label key={x} className="chip"><input className="sr-only" type="radio" name="theme" checked={theme === x} onChange={() => setTheme(x)} />{t("theme." + x)}</label>
        ))}
      </div>
      <p className="fld__hint">{t("theme.hint")}</p>
    </fieldset>
  );
}

function DetailsForm({ user }: { user: SessionUser }) {
  const { t } = useI18n();
  const toast = useToast();
  const form = useForm({ full_name: user.full_name ?? "", phone: user.phone ?? "" }, (v) => {
    const e: Errors = {};
    if (!v.full_name.trim()) e.full_name = t("srv.required");
    return e;
  });
  const { values: v, set, errors: e } = form;
  return (
    <form
      ref={form.formRef}
      className="panel"
      noValidate
      onSubmit={(ev) => {
        ev.preventDefault();
        void form.submit(async (values) => {
          updateSession({ user: await api.patch<SessionUser>("/auth/me/", values) });
          toast(t("profile.saved"));
        });
      }}
    >
      <h2 className="panel__title">{t("profile.details")}</h2>
      <FormAlert text={form.formError} />
      <div className="form-grid">
        <TextField label={t("users.fullName")} required maxLength={255} autoComplete="name" value={v.full_name} error={e.full_name} onChange={(full_name) => set({ full_name })} />
        <TextField label={t("ui.phone")} type="tel" maxLength={20} autoComplete="tel" value={v.phone} error={e.phone} onChange={(phone) => set({ phone })} />
      </div>
      <div className="actions actions--panel"><Submit label={t("ui.save")} busy={form.busy} disabled={!form.dirty} /></div>
    </form>
  );
}

const NO_PASSWORDS = { current_password: "", new_password: "", again: "" };

function PasswordForm() {
  const { t } = useI18n();
  const toast = useToast();
  const form = useForm(NO_PASSWORDS, (v) => {
    const e: Errors = {};
    if (!v.current_password) e.current_password = t("srv.required");
    if (!v.new_password) e.new_password = t("srv.required");
    else if (v.again !== v.new_password) e.again = t("profile.password.different");
    return e;
  });
  const { values: v, set, errors: e } = form;
  return (
    <form
      ref={form.formRef}
      className="panel"
      noValidate
      onSubmit={async (ev) => {
        ev.preventDefault();
        const ok = await form.submit(async ({ current_password, new_password }) => {
          // The old password signed out every device, this one too, unless it takes the new tokens.
          updateSession(await api.post<{ access: string; refresh: string }>("/auth/me/password/", { current_password, new_password }));
          toast(t("profile.password.saved"));
        });
        if (ok) form.reset(NO_PASSWORDS);
      }}
    >
      <h2 className="panel__title">{t("users.password.reset")}</h2>
      <FormAlert text={form.formError} />
      <div className="form-grid form-grid--3">
        <TextField label={t("profile.password.current")} type="password" required autoComplete="current-password" value={v.current_password} error={e.current_password} onChange={(current_password) => set({ current_password })} />
        <TextField label={t("users.password.new")} type="password" required autoComplete="new-password" value={v.new_password} error={e.new_password} hint={t("profile.password.others")} onChange={(new_password) => set({ new_password })} />
        <TextField label={t("profile.password.again")} type="password" required autoComplete="new-password" value={v.again} error={e.again} onChange={(again) => set({ again })} />
      </div>
      <div className="actions actions--panel"><Submit label={t("users.password.reset")} busy={form.busy} disabled={!form.dirty} /></div>
    </form>
  );
}
