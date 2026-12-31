import { centerName } from "../../components/documents/CenterField";
import { CheckField, SelectField, TextField, useForm, type Errors } from "../../components/ui/form";
import { RecordDialog } from "../../components/ui/RecordDialog";
import { useToast } from "../../components/ui/Toast";
import { api } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import type { CostCenter } from "../../lib/refData";

/** The center and all that is under it: none of them can be its parent. */
function below(center: CostCenter, centers: CostCenter[]): Set<string> {
  const found = new Set([center.id]);
  for (const id of found) for (const c of centers) if (c.parent === id) found.add(c.id);
  return found;
}

/** Adds a cost center or changes one. */
export function CostCenterDialog({ center, centers, onSaved, onClose }: { center: CostCenter | null; centers: CostCenter[]; onSaved: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const form = useForm({ code: center?.code ?? "", name: center?.name ?? "", parent: center?.parent ?? "", is_active: center?.is_active ?? true }, (v) => {
    const e: Errors = {};
    if (!v.name.trim()) e.name = t("srv.required");
    if (!v.code.trim()) e.code = t("srv.required");
    return e;
  });
  const { values: v, set, errors: e } = form;
  const out = center ? below(center, centers) : new Set<string>();
  const parents = centers.filter((c) => !out.has(c.id) && (c.is_active || c.id === v.parent)).map((c) => ({ value: c.id, label: centerName(c) }));
  return (
    <RecordDialog
      title={center?.name ?? t("cc.new")}
      form={form}
      onSave={async (values) => {
        const body = { ...values, parent: values.parent || null };
        const saved = center ? await api.patch<CostCenter>(`/accounting/cost-centers/${center.id}/`, body) : await api.post<CostCenter>("/accounting/cost-centers/", body);
        toast(t(center ? "ui.saved" : "ui.created", { name: saved.name }));
        onSaved();
      }}
      onClose={onClose}
    >
      <TextField wide label={t("ui.name")} required maxLength={120} value={v.name} error={e.name} hint={t("cc.name.hint")} onChange={(name) => set({ name })} />
      <TextField label={t("ui.code")} required maxLength={20} value={v.code} error={e.code} onChange={(code) => set({ code })} />
      <SelectField label={t("cc.parent")} value={v.parent} error={e.parent} placeholder={t("cc.top")} options={parents} onChange={(parent) => set({ parent })} />
      <CheckField wide label={t("ui.active")} hint={t("cc.active.hint")} checked={v.is_active} onChange={(is_active) => set({ is_active })} />
    </RecordDialog>
  );
}
