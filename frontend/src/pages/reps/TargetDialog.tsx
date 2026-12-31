import { useState } from "react";
import { PartyField } from "../../components/documents/pickers";
import { Field, NumberField, SelectField, TextField, useForm, type Errors } from "../../components/ui/form";
import { RecordDialog } from "../../components/ui/RecordDialog";
import { useToast } from "../../components/ui/Toast";
import { seesWholeCompany } from "../../lib/access";
import { api } from "../../lib/api";
import { inputText, isDecimal, toCents } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import type { Rep } from "../../lib/refData";
import type { Session } from "../../lib/session";
import { serverDay } from "../dashboard/viewsApi";
import { TARGETS_PATH, firstOf, monthOf, type Target } from "./rep";

type Of = "rep" | "customer";

/** The target of a rep or of a customer for one month. */
export function TargetDialog({ session, target, reps, start, onSaved, onClose }: { session: Session; target: Target | null; reps: Rep[]; start: Of; onSaved: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [of, setOf] = useState<Of>(target ? (target.customer ? "customer" : "rep") : start);
  const form = useForm(
    {
      month: monthOf(target?.month ?? serverDay()),
      sales_rep: target?.sales_rep ?? "",
      customer: target?.customer ? { id: target.customer, name: target.customer_name ?? "" } : null,
      amount: target && toCents(target.amount) ? inputText(target.amount) : "",
      invoice_count: target?.invoice_count ? String(target.invoice_count) : "",
    },
    (v) => {
      const e: Errors = {};
      if (!v.month) e.month = t("srv.date");
      if (of === "rep" && !v.sales_rep) e.sales_rep = t("target.rep.required");
      if (of === "customer" && !v.customer) e.customer = t("doc.customer.required");
      if (!isDecimal(v.amount || "0")) e.amount = t("srv.number");
      else if (!/^\d{0,6}$/.test(v.invoice_count)) e.invoice_count = t("srv.number");
      else if (toCents(v.amount || "0") === 0n && !Number(v.invoice_count)) e.amount = t("target.empty");
      return e;
    }
  );
  const { values: v, set, errors: e } = form;
  const save = async (values: typeof v) => {
    const body = {
      month: firstOf(values.month),
      sales_rep: of === "rep" ? values.sales_rep : null,
      customer: of === "customer" ? values.customer?.id : null,
      amount: values.amount || "0",
      invoice_count: Number(values.invoice_count || "0"),
    };
    if (target) await api.patch<Target>(`${TARGETS_PATH}${target.id}/`, body);
    else await api.post<Target>(TARGETS_PATH, body);
    toast(t("target.saved"));
    onSaved();
  };
  return (
    <RecordDialog title={t(target ? "target.edit" : "target.new")} form={form} onSave={save} onClose={onClose}>
      <SelectField label={t("target.of")} required value={of} options={[{ value: "rep", label: t("rep.one") }, ...(seesWholeCompany(session) ? [{ value: "customer", label: t("doc.customer") }] : [])]} onChange={(x) => setOf(x as Of)} />
      {of === "rep" ? (
        <SelectField label={t("rep.one")} required value={v.sales_rep} error={e.sales_rep} placeholder={t("ui.choose")} options={reps.filter((r) => (r.is_active && r.can_edit) || r.id === target?.sales_rep).map((r) => ({ value: r.id, label: r.name }))} onChange={(sales_rep) => set({ sales_rep })} />
      ) : (
        <PartyField session={session} side="customer" value={v.customer} error={e.customer} onPick={(p) => set({ customer: { id: p.id, name: p.name } })} />
      )}
      <Field label={t("target.month")} required error={e.month}>
        {(a) => <input id={a.id} className="inp" type="month" dir="ltr" value={v.month} aria-describedby={a.describedBy} aria-invalid={a.invalid} aria-required onChange={(ev) => set({ month: ev.target.value })} />}
      </Field>
      <NumberField label={t("target.amount")} suffix={currencyLabel(t)} value={v.amount} error={e.amount} hint={t("target.amount.hint")} onChange={(amount) => set({ amount })} />
      <TextField label={t("target.count")} maxLength={6} value={v.invoice_count} error={e.invoice_count} onChange={(invoice_count) => set({ invoice_count })} />
    </RecordDialog>
  );
}
