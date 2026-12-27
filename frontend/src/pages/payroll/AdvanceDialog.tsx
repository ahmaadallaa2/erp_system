import { Picker } from "../../components/ui/Picker";
import { Field, NumberField, SelectField, TextField, useForm, type Errors } from "../../components/ui/form";
import { RecordDialog } from "../../components/ui/RecordDialog";
import { useToast } from "../../components/ui/Toast";
import { api } from "../../lib/api";
import { decimalText, inputText, isDecimal, toCents } from "../../lib/decimal";
import { currencyLabel, foldSearch } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { serverDay } from "../dashboard/viewsApi";
import { ADVANCES, at, EMPLOYEES, monthFrom, monthText, type Advance, type AdvanceDetail } from "./payroll";

interface Person {
  id: string;
  name: string;
  job_title: string;
  branch_name: string;
}

let names: Promise<Person[]> | null = null;
const loadNames = () => (names ??= api.get<Person[]>(at(EMPLOYEES) + "names/").finally(() => setTimeout(() => (names = null), 5000)));

/** Asks for an advance, or changes one that waits. It says when the last instalment will be. */
export function AdvanceDialog({ employee, advance, onDone, onClose }: { employee?: { id: string; name: string }; advance?: AdvanceDetail; onDone: (saved: Advance) => void | Promise<void>; onClose: () => void }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const cur = currencyLabel(t);
  const today = serverDay();
  const form = useForm(
    {
      employee: employee ? { id: employee.id, name: employee.name } : advance ? { id: advance.employee, name: advance.employee_name } : null,
      amount: inputText(advance?.amount),
      instalment: inputText(advance?.instalment),
      first_month: advance?.first_month ?? monthFrom(today, 0),
      date: advance?.date ?? today,
      reason: advance?.reason ?? "",
    },
    (v) => {
      const e: Errors = {};
      if (!v.employee) e.employee = t("srv.required");
      for (const field of ["amount", "instalment"] as const) if (!isDecimal(v[field]) || toCents(v[field]) === 0n) e[field] = t("srv.amount");
      if (!e.amount && !e.instalment && toCents(v.instalment) > toCents(v.amount)) e.instalment = t("srv.adv.instalment");
      if (!v.date) e.date = t("srv.date");
      return e;
    }
  );
  const { values: v, set, errors: e } = form;
  const good = isDecimal(v.amount) && isDecimal(v.instalment) && toCents(v.instalment) > 0n && toCents(v.amount) >= toCents(v.instalment);
  const count = good ? Number((toCents(v.amount) + toCents(v.instalment) - 1n) / toCents(v.instalment)) : 0;
  const months = Array.from({ length: 13 }, (_, i) => monthFrom(v.date || today, i)).map((value) => ({ value, label: monthText(value, lang) }));
  return (
    <RecordDialog
      title={t(advance ? "adv.edit" : "adv.new")}
      form={form}
      saveLabel={t(advance ? "ui.save" : "adv.ask")}
      onSave={async ({ employee: person, ...values }) => {
        const body = { ...values, employee: person!.id };
        const saved = await (advance ? api.patch<Advance>(at(ADVANCES, advance.id), body) : api.post<Advance>(at(ADVANCES), body));
        toast(t(advance ? "doc.saved" : "adv.asked"));
        await onDone(saved);
      }}
      onClose={onClose}
    >
      {!employee && (
        <Field wide label={t("adv.employee")} required error={e.employee}>
          {(a) => (
            <Picker<Person>
              id={a.id}
              value={v.employee?.name ?? ""}
              search={async (query) => {
                const wanted = foldSearch(query);
                return (await loadNames()).filter((p) => foldSearch(p.name).includes(wanted)).slice(0, 20).map((p) => ({ id: p.id, data: p, label: p.name, hint: [p.job_title, p.branch_name].filter(Boolean).join(lang === "ar" ? "، " : ", ") }));
              }}
              onPick={({ data }) => set({ employee: { id: data.id, name: data.name } })}
              placeholder={t("adv.employee.search")}
              invalid={!!e.employee}
              describedBy={a.describedBy}
              required
            />
          )}
        </Field>
      )}
      <NumberField label={t("pay.amount")} required suffix={cur} value={v.amount} error={e.amount} onChange={(amount) => set({ amount })} />
      <NumberField label={t("adv.instalment")} required suffix={cur} value={v.instalment} error={e.instalment} onChange={(instalment) => set({ instalment })} />
      <SelectField label={t("adv.first")} required value={v.first_month} error={e.first_month} options={months} onChange={(first_month) => set({ first_month })} />
      <TextField label={t("adv.date")} type="date" required value={v.date} error={e.date} onChange={(date) => set({ date, first_month: v.first_month < monthFrom(date || today, 0) ? monthFrom(date || today, 0) : v.first_month })} />
      <TextField wide label={t("adv.reason")} maxLength={1000} value={v.reason} error={e.reason} onChange={(reason) => set({ reason })} />
      {count > 0 && <p className="note fld--wide" aria-live="polite">{t(count === 1 ? "adv.plan.one" : "adv.plan", { n: count, amount: decimalText(v.instalment), last: monthText(monthFrom(v.first_month, count - 1), lang) })}</p>}
    </RecordDialog>
  );
}
