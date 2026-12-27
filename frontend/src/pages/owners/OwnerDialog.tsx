import { NumberField, TextAreaField, TextField, useForm, type Errors } from "../../components/ui/form";
import { RecordDialog } from "../../components/ui/RecordDialog";
import { useToast } from "../../components/ui/Toast";
import { api } from "../../lib/api";
import { inputText, isDecimal, toCents } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { at, OWNERS, type OwnerRow } from "./owner";

type Fields = Pick<OwnerRow, "id" | "name" | "phone" | "agreed_capital" | "opening_capital" | "notes">;

export function OwnerDialog({ owner, onDone, onClose }: { owner: Fields | null; onDone: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const cur = currencyLabel(t);
  const form = useForm(
    { name: owner?.name ?? "", phone: owner?.phone ?? "", agreed_capital: inputText(owner?.agreed_capital) || "0", opening_capital: inputText(owner?.opening_capital) || "0", notes: owner?.notes ?? "" },
    (v) => {
      const e: Errors = {};
      if (!v.name.trim()) e.name = t("srv.required");
      for (const field of ["agreed_capital", "opening_capital"] as const) if (!isDecimal(v[field])) e[field] = t("srv.number");
      if (!e.agreed_capital && !e.opening_capital && toCents(v.agreed_capital) < toCents(v.opening_capital)) e.agreed_capital = t("srv.own.agreed");
      return e;
    }
  );
  const { values: v, set, errors: e } = form;
  return (
    <RecordDialog
      title={t(owner ? "own.edit" : "own.add")}
      form={form}
      onSave={async (values) => {
        await (owner ? api.patch(at(OWNERS, owner.id), values) : api.post(at(OWNERS), values));
        toast(t(owner ? "doc.saved" : "own.added", { name: values.name }));
        onDone();
      }}
      onClose={onClose}
    >
      <TextField label={t("ui.name")} required maxLength={255} value={v.name} error={e.name} onChange={(name) => set({ name })} />
      <TextField label={t("ui.phone")} type="tel" maxLength={30} value={v.phone} error={e.phone} onChange={(phone) => set({ phone })} />
      <NumberField label={t("own.agreed")} suffix={cur} value={v.agreed_capital} error={e.agreed_capital} hint={t("own.agreed.hint")} onChange={(agreed_capital) => set({ agreed_capital })} />
      <NumberField label={t("own.opening")} suffix={cur} value={v.opening_capital} error={e.opening_capital} hint={t("own.opening.hint")} onChange={(opening_capital) => set({ opening_capital })} />
      <TextAreaField wide label={t("ui.notes")} value={v.notes} error={e.notes} onChange={(notes) => set({ notes })} />
    </RecordDialog>
  );
}
