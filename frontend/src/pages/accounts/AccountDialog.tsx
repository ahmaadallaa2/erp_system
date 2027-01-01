import { CheckField, SelectField, TextField, useForm, type Errors } from "../../components/ui/form";
import { RecordDialog } from "../../components/ui/RecordDialog";
import { useToast } from "../../components/ui/Toast";
import { api } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import type { Account, CostCenter } from "../../lib/refData";

type Row = Account & { parent: string | null };

/** The accounts every company starts with. Documents post to them by code, so only their name can change. */
const STANDARD = new Set(["1000", "1001", "1002", "1003", "1004", "2000", "2001", "3000", "3001", "4000", "4001", "5000", "5001", "5002", "5003"]);

/** Adds an account under a group, or renames one. */
export function AccountDialog({ account, groups, centers, onSaved, onClose }: { account: Row | null; groups: Row[]; centers: CostCenter[]; onSaved: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const fixed = account !== null && STANDARD.has(account.code);
  const initial = {
    name: account?.name ?? "",
    code: account?.code ?? "",
    parent: account?.parent ?? groups.find((g) => g.account_type === "expense")?.id ?? "",
    is_active: account?.is_active ?? true,
    requires_cost_center: account?.requires_cost_center ?? false,
  };
  const form = useForm(initial, (v) => {
    const e: Errors = {};
    if (!v.name.trim()) e.name = t("srv.required");
    if (!v.code.trim()) e.code = t("srv.required");
    if (!v.parent && !fixed) e.parent = t("srv.required");
    return e;
  });
  const { values: v, set, errors: e } = form;
  const save = async (values: typeof initial) => {
    if (account) await api.patch(`/accounting/accounts/${account.id}/`, fixed ? { name: values.name, requires_cost_center: values.requires_cost_center } : values);
    else await api.post("/accounting/accounts/", values);
    toast(t(account ? "ui.saved" : "ui.created", { name: values.name }));
    onSaved();
  };
  const choices = groups.filter((g) => !account || g.account_type === account.account_type);
  return (
    <RecordDialog title={account ? account.name : t("coa.new")} form={form} onSave={save} onClose={onClose}>
      {fixed && <p className="fld__hint fld--wide">{t("coa.standard")}</p>}
      <TextField wide label={t("ui.name")} required maxLength={255} value={v.name} error={e.name} onChange={(name) => set({ name })} />
      <TextField label={t("ui.code")} required maxLength={50} disabled={fixed} value={v.code} error={e.code} onChange={(code) => set({ code })} />
      <SelectField label={t("coa.parent")} required disabled={fixed} value={v.parent} error={e.parent} placeholder={v.parent ? undefined : fixed ? "—" : t("ui.choose")} options={choices.map((g) => ({ value: g.id, label: `${g.code} ${g.name}` }))} onChange={(parent) => set({ parent })} />
      {(centers.length > 0 || v.requires_cost_center) && (!account || account.is_postable) && <CheckField wide label={t("cc.require")} hint={t("cc.require.hint")} checked={v.requires_cost_center} onChange={(requires_cost_center) => set({ requires_cost_center })} />}
      {account && !fixed && <CheckField wide label={t("ui.active")} hint={t("coa.active.hint")} checked={v.is_active} onChange={(is_active) => set({ is_active })} />}
    </RecordDialog>
  );
}
