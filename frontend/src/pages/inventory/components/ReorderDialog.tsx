import { NumberField, useForm, type Errors } from "../../../components/ui/form";
import { RecordDialog } from "../../../components/ui/RecordDialog";
import { useToast } from "../../../components/ui/Toast";
import { api } from "../../../lib/api";
import { inputText, isDecimal } from "../../../lib/decimal";
import { useI18n } from "../../../lib/i18n";
import type { Balance } from "../inventoryData";

/** When one warehouse is low on one product. The dashboard and Ask Wethaq read this limit. */
export function ReorderDialog({ balance, place, onSaved, onClose }: { balance: Balance; place: string; onSaved: () => void; onClose: () => void }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const form = useForm({ reorder_point: inputText(balance.reorder) }, (v) => {
    const e: Errors = {};
    if (!isDecimal(v.reorder_point)) e.reorder_point = t("srv.number");
    return e;
  });
  const name = balance.name[lang];
  return (
    <RecordDialog
      title={name}
      form={form}
      size="sm"
      onSave={async (values) => {
        await api.patch(`/inventory/stock-balances/${balance.id}/`, values);
        toast(t("ui.saved", { name }));
        onSaved();
      }}
      onClose={onClose}
    >
      <NumberField wide label={t("inv.reorder", { place })} required suffix={balance.unit[lang]} value={form.values.reorder_point} error={form.errors.reorder_point} hint={t("inv.reorder.hint")} onChange={(reorder_point) => form.set({ reorder_point })} />
    </RecordDialog>
  );
}
