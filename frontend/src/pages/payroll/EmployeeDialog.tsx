import { usePlaces } from "../../components/documents/usePlaces";
import { NumberField, SelectField, TextAreaField, TextField, useForm, type Errors } from "../../components/ui/form";
import { RecordDialog } from "../../components/ui/RecordDialog";
import { useToast } from "../../components/ui/Toast";
import { seesWholeCompany } from "../../lib/access";
import { api } from "../../lib/api";
import { inputText, isDecimal, toCents } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { serverDay } from "../dashboard/viewsApi";
import { at, EMPLOYEES, monthChoices, monthFrom, PARTS, type Employee, type Parts, type Salary } from "./payroll";
import "./payroll.css";

interface Props {
  session: Session;
  /** Null adds an employee, with the first salary. */
  employee: Employee | null;
  onDone: (saved: Employee) => void | Promise<void>;
  onClose: () => void;
}

const NO_PARTS: Parts = { basic: "", housing: "", transport: "", other: "" };

/** The parts of a salary that were typed; the empty ones are zero. */
const partsOf = (v: Parts): Parts => Object.fromEntries(PARTS.map((part) => [part, v[part] || "0"])) as Parts;

function checkParts(v: Parts, t: ReturnType<typeof useI18n>["t"], needed: boolean): Errors {
  const e: Errors = {};
  for (const part of PARTS) if (v[part] && !isDecimal(v[part])) e[part] = t("srv.number");
  const any = PARTS.some((part) => v[part]);
  if (!e.basic && (needed || any) && (!v.basic || toCents(v.basic) === 0n)) e.basic = t("srv.amount");
  return e;
}

export function EmployeeDialog({ session, employee, onDone, onClose }: Props) {
  const { t } = useI18n();
  const toast = useToast();
  const places = usePlaces(session, false);
  const whole = seesWholeCompany(session);
  const form = useForm(
    { name: employee?.name ?? "", job_title: employee?.job_title ?? "", phone: employee?.phone ?? "", branch: employee?.branch ?? "", hired_on: employee?.hired_on ?? serverDay(), left_on: employee?.left_on ?? "", notes: employee?.notes ?? "", ...NO_PARTS },
    (v) => {
      const e: Errors = employee ? {} : checkParts(v, t, false);
      if (!v.name.trim()) e.name = t("srv.required");
      if (!v.hired_on) e.hired_on = t("srv.date");
      if (whole && !v.branch && !places.defaultBranch) e.branch = t("srv.branchRequired");
      if (v.left_on && v.left_on < v.hired_on) e.left_on = t("srv.emp.left");
      return e;
    }
  );
  const { values: v, set, errors: e } = form;
  const branch = v.branch || places.defaultBranch;
  return (
    <RecordDialog
      title={t(employee ? "emp.edit" : "emp.new")}
      form={form}
      onSave={async ({ basic, housing, transport, other, left_on, ...values }) => {
        const body = { ...values, branch: branch || undefined };
        const salary = basic ? { effective_from: values.hired_on, ...partsOf({ basic, housing, transport, other }) } : undefined;
        const saved = await (employee ? api.patch<Employee>(at(EMPLOYEES, employee.id), { ...body, left_on: left_on || null }) : api.post<Employee>(at(EMPLOYEES), { ...body, salary }));
        toast(t(employee ? "doc.saved" : "ui.created", { name: values.name }));
        await onDone(saved);
      }}
      onClose={onClose}
    >
      <TextField label={t("ui.name")} required maxLength={255} value={v.name} error={e.name} onChange={(name) => set({ name })} />
      <TextField label={t("emp.job")} maxLength={255} value={v.job_title} error={e.job_title} onChange={(job_title) => set({ job_title })} />
      <TextField label={t("ui.phone")} type="tel" maxLength={30} value={v.phone} error={e.phone} onChange={(phone) => set({ phone })} />
      {whole && <SelectField label={t("ui.branch")} required value={branch} error={e.branch} placeholder={branch ? undefined : t("ui.choose")} options={places.branches.map((b) => ({ value: b.id, label: b.name }))} onChange={(value) => set({ branch: value })} />}
      <TextField label={t("emp.hired")} type="date" required value={v.hired_on} error={e.hired_on} onChange={(hired_on) => set({ hired_on })} />
      {employee && <TextField label={t("emp.left")} type="date" value={v.left_on} error={e.left_on} hint={t("emp.left.hint")} onChange={(left_on) => set({ left_on })} />}
      {!employee && (
        <>
          <h3 className="form-grid__title">{t("sal.title")}</h3>
          <PartFields values={v} errors={e} set={set} />
        </>
      )}
      <TextAreaField wide label={t("ui.notes")} value={v.notes} error={e.notes} onChange={(notes) => set({ notes })} />
    </RecordDialog>
  );
}

function PartFields({ values, errors, set, needed }: { values: Parts; errors: Errors; set: (change: Partial<Parts>) => void; needed?: boolean }) {
  const { t } = useI18n();
  return PARTS.map((part) => <NumberField key={part} label={t("sal." + part)} required={needed && part === "basic"} suffix={currencyLabel(t)} value={values[part]} error={errors[part]} onChange={(value) => set({ [part]: value })} />);
}

/** A raise, or the first salary: it holds from a month on. */
export function SalaryDialog({ employee, now, first, onDone, onClose }: { employee: Employee; now?: Salary; /** The first month that has no approved payroll. */ first: string; onDone: () => Promise<void>; onClose: () => void }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const months = monthChoices(monthFrom(serverDay(), 3), 40, lang).filter((m) => m.value >= first);
  const today = monthFrom(serverDay(), 0);
  const form = useForm(
    { effective_from: today < first ? first : today, ...(now ? (Object.fromEntries(PARTS.map((part) => [part, inputText(now[part])])) as Parts) : NO_PARTS) },
    (v) => checkParts(v, t, true)
  );
  const { values: v, set, errors: e } = form;
  return (
    <RecordDialog
      title={t("sal.set", { name: employee.name })}
      form={form}
      onSave={async (values) => {
        await api.post(at(EMPLOYEES, employee.id) + "salaries/", { effective_from: values.effective_from, ...partsOf(values) });
        toast(t("doc.saved"));
        await onDone();
      }}
      onClose={onClose}
    >
      <SelectField wide label={t("sal.from")} required value={v.effective_from} error={e.effective_from} hint={t("sal.from.hint")} options={months} onChange={(effective_from) => set({ effective_from })} />
      <PartFields needed values={v} errors={e} set={set} />
    </RecordDialog>
  );
}
