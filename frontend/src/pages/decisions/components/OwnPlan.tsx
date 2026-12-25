import { Submit } from "../../../components/ui/Dialog";
import { FormAlert, useForm } from "../../../components/ui/form";
import { useLeaveGuard } from "../../../components/documents/useLeaveGuard";
import { useI18n } from "../../../lib/i18n";
import type { Decision, LineQuantity } from "../contract";
import { checkQuantities, QuantityTable, Step, toLineQuantities } from "./parts";

/** Step 2: what the owner would buy, before they see the proposal. */
export function OwnPlan({ doc, onSave }: { doc: Decision; onSave: (lines: LineQuantity[]) => Promise<void> }) {
  const { t } = useI18n();
  const form = useForm({ quantities: {} as Record<string, string> }, (v) => checkQuantities(t, doc.lines, v.quantities));
  const guard = useLeaveGuard(form.dirty);
  return (
    <Step id="own" n={2} title={t("dec.own.title")}>
      <p className="note note--in dec-why"><strong>{t("dec.own.why")}</strong> {t("dec.own.whyBody")}</p>
      <form ref={form.formRef} noValidate onSubmit={(e) => { e.preventDefault(); void form.submit((v) => onSave(toLineQuantities(doc, v.quantities))); }}>
        <FormAlert text={form.formError} />
        <QuantityTable doc={doc} quantities={form.values.quantities} errors={form.errors} onChange={(quantities) => form.set({ quantities })} />
        <div className="dec-actions">
          <Submit label={t("dec.own.save")} busy={form.busy} />
          <p className="fld__hint">{t("dec.own.final")}</p>
        </div>
      </form>
      {guard.dialog}
    </Step>
  );
}
