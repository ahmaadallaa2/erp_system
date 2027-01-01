import { useCallback } from "react";
import { CheckField, SelectField, TextField, useForm, type Errors } from "../../components/ui/form";
import { RecordDialog } from "../../components/ui/RecordDialog";
import { useToast } from "../../components/ui/Toast";
import { can, seesWholeCompany } from "../../lib/access";
import { api } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { forget, refList, type Branch, type Rep } from "../../lib/refData";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { REPS_PATH } from "./rep";

interface Person {
  id: string;
  full_name: string;
  is_active: boolean;
}
const NO_BRANCHES: Branch[] = [];
const NO_PEOPLE: Person[] = [];

/** A sales rep. The account is chosen by whoever may read the users of the company. */
export function RepDialog({ session, rep, onSaved, onClose }: { session: Session; rep: Rep | null; onSaved: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const whole = seesWholeCompany(session);
  const readsUsers = can(session.user, "users.user.manage");
  const branches = useRemote<Branch[]>(useCallback(() => refList("branches"), []), NO_BRANCHES).data;
  const people = useRemote<Person[]>(useCallback(() => (readsUsers ? api.get<Person[]>("/auth/users/") : Promise.resolve(NO_PEOPLE)), [readsUsers]), NO_PEOPLE).data;
  const form = useForm({ name: rep?.name ?? "", phone: rep?.phone ?? "", branch: rep?.branch ?? (whole ? "" : (session.user?.branch_id ?? "")), user: rep?.user ?? "", is_active: rep?.is_active ?? true }, (v) => {
    const e: Errors = {};
    if (!v.name.trim()) e.name = t("srv.required");
    return e;
  });
  const { values: v, set, errors: e } = form;
  const save = async (values: typeof v) => {
    const { user, ...rest } = values;
    const body = { ...rest, name: values.name.trim(), branch: values.branch || null, ...(readsUsers ? { user: user || null } : {}) };
    const saved = rep ? await api.patch<Rep>(`${REPS_PATH}${rep.id}/`, body) : await api.post<Rep>(REPS_PATH, body);
    forget("reps");
    toast(t(rep ? "ui.saved" : "ui.created", { name: saved.name }));
    onSaved();
  };
  return (
    <RecordDialog title={rep ? rep.name : t("rep.new")} form={form} onSave={save} onClose={onClose}>
      <TextField label={t("ui.name")} required maxLength={150} value={v.name} error={e.name} onChange={(name) => set({ name })} />
      <TextField label={t("ui.phone")} type="tel" maxLength={20} value={v.phone} error={e.phone} onChange={(phone) => set({ phone })} />
      <SelectField disabled={!whole} label={t("ui.branch")} value={v.branch} error={e.branch} hint={t(v.branch ? "rep.branch.hint" : "rep.branch.hint.all")} placeholder={t("branch.all")} options={branches.filter((b) => b.is_active || b.id === rep?.branch).map((b) => ({ value: b.id, label: b.name }))} onChange={(branch) => set({ branch })} />
      {readsUsers && <SelectField label={t("rep.user")} value={v.user} error={e.user} hint={t("rep.user.hint")} placeholder={t("rep.user.none")} options={people.filter((p) => p.is_active || p.id === rep?.user).map((p) => ({ value: p.id, label: p.full_name }))} onChange={(user) => set({ user })} />}
      <CheckField wide label={t("ui.active")} hint={t("rep.active.hint")} checked={v.is_active} onChange={(is_active) => set({ is_active })} />
    </RecordDialog>
  );
}
