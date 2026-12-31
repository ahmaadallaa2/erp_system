import { useCallback, useId, useRef, useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
import { useI18n } from "../../lib/i18n";
import { ApiError } from "../../lib/api";
import { toDecimalText } from "../../lib/decimal";
import { errorText, serverText } from "../../lib/serverText";
import "./ui.css";

export type Errors = Record<string, string>;

/**
 * State of one form: values, a message per field, and a submit that puts the server's answer next to the field it is
 * about. `check` returns the messages of the fields that are wrong; nothing is sent while there is one.
 */
export function useForm<V extends object>(initial: V, check?: (values: V) => Errors) {
  const { t } = useI18n();
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(initial);
  const formRef = useRef<HTMLFormElement>(null);
  const dirty = JSON.stringify(values) !== JSON.stringify(saved);

  const set = useCallback((change: Partial<V>) => {
    setValues((v) => ({ ...v, ...change }));
    setErrors((e) => {
      const next = { ...e };
      // "lines" also clears the messages of its rows: "lines.<key>.quantity".
      for (const name of Object.keys(change)) for (const key of Object.keys(next)) if (key === name || key.startsWith(name + ".")) delete next[key];
      return next;
    });
  }, []);

  const focusFirstError = () =>
    window.setTimeout(() => {
      const wrong = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? formRef.current?.querySelector<HTMLElement>(".alert");
      wrong?.focus({ preventScroll: true });
      wrong?.scrollIntoView({ block: "center" }); // with its message, which is under the field
    }, 30); // after the messages are on the page

  /** Runs `send` unless the form is wrong or already sending. True when it went through. */
  const submit = async (send: (values: V) => Promise<void>): Promise<boolean> => {
    if (busy) return false;
    const wrong = check?.(values) ?? {};
    setErrors(wrong);
    setFormError(null);
    if (Object.keys(wrong).length) {
      focusFirstError();
      return false;
    }
    setBusy(true);
    try {
      await send(values);
      setSaved(values);
      return true;
    } catch (e) {
      const known: Errors = {};
      let rest: string | null = errorText(t, e);
      if (e instanceof ApiError && e.status === 400) {
        // Only messages of fields that this form shows go next to a field; the others stay on top.
        for (const [name, message] of Object.entries(e.fields)) if (name.split(".")[0] in values) known[name] = serverText(t, message);
        if (Object.keys(known).length === Object.keys(e.fields).length && Object.keys(known).length) rest = null;
      }
      setErrors(known);
      setFormError(rest);
      focusFirstError();
      return false;
    } finally {
      setBusy(false);
    }
  };

  /** Starts again from other values, for example a record that has just been read. */
  const reset = useCallback((next: V) => {
    setValues(next);
    setSaved(next);
    setErrors({});
    setFormError(null);
  }, []);

  return { values, set, errors, setErrors, formError, setFormError, busy, dirty, submit, reset, formRef };
}

interface FieldProps {
  label: string;
  error?: string;
  hint?: ReactNode;
  required?: boolean;
  /** Takes the whole row of a two-column form. */
  wide?: boolean;
  children: (ids: { id: string; describedBy: string | undefined; invalid: true | undefined; required: true | undefined }) => ReactNode;
}

/** Label, control, hint and message, tied together for screen readers. */
export function Field({ label, error, hint, required, wide, children }: FieldProps) {
  const { t } = useI18n();
  const id = useId();
  const describedBy = [error ? id + "-e" : "", hint ? id + "-h" : ""].filter(Boolean).join(" ") || undefined;
  return (
    <div className={"fld" + (wide ? " fld--wide" : "")}>
      <label className="fld__label" htmlFor={id}>
        {label}
        {!required && <span className="fld__opt"> {t("ui.optional")}</span>}
      </label>
      {children({ id, describedBy, invalid: error ? true : undefined, required: required || undefined })}
      {hint && <p className="fld__hint" id={id + "-h"}>{hint}</p>}
      {error && <p className="fld__error" id={id + "-e"}>{error}</p>}
    </div>
  );
}

type Base = Omit<FieldProps, "children">;

interface TextProps extends Base {
  value: string;
  onChange: (value: string) => void;
  type?: "text" | "email" | "tel" | "url" | "password" | "date";
  maxLength?: number;
  disabled?: boolean;
  autoComplete?: InputHTMLAttributes<HTMLInputElement>["autoComplete"];
}

export function TextField({ value, onChange, type = "text", maxLength, disabled, autoComplete = "off", ...field }: TextProps) {
  return (
    <Field {...field}>
      {(a) => (
        <input
          id={a.id}
          className="inp"
          type={type}
          value={value}
          maxLength={maxLength}
          disabled={disabled}
          autoComplete={autoComplete}
          // Addresses, numbers and dates read left to right in Arabic too; a name follows its own letters.
          dir={type === "text" ? "auto" : "ltr"}
          aria-describedby={a.describedBy}
          aria-invalid={a.invalid}
          aria-required={a.required}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

export function TextAreaField({ value, onChange, disabled, rows = 2, ...field }: Base & { value: string; onChange: (value: string) => void; disabled?: boolean; rows?: number }) {
  return (
    <Field {...field}>
      {(a) => (
        <textarea id={a.id} className="inp inp--area" rows={rows} dir="auto" value={value} disabled={disabled} aria-describedby={a.describedBy} aria-invalid={a.invalid} onChange={(e) => onChange(e.target.value)} />
      )}
    </Field>
  );
}

/** A number typed as text: Arabic digits work, and nothing is rounded on the way. */
export function NumberInput({ value, onChange, ...rest }: { value: string; onChange: (value: string) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  return <input {...rest} className={"inp inp--num " + (rest.className ?? "")} type="text" inputMode="decimal" dir="ltr" autoComplete="off" value={value} onChange={(e) => onChange(toDecimalText(e.target.value))} />;
}

export function NumberField({ value, onChange, disabled, suffix, ...field }: Base & { value: string; onChange: (value: string) => void; disabled?: boolean; suffix?: string }) {
  return (
    <Field {...field}>
      {(a) => (
        <span className="inp-wrap">
          <NumberInput id={a.id} value={value} onChange={onChange} disabled={disabled} aria-describedby={a.describedBy} aria-invalid={a.invalid} aria-required={a.required} />
          {suffix && <span className="inp-wrap__suffix">{suffix}</span>}
        </span>
      )}
    </Field>
  );
}

export interface Choice {
  value: string;
  label: string;
}

/** The browser's own select: short lists, and the best picker on a phone. */
/** The select of a form without its label: in a table the column names it. */
export function SelectInput({ value, onChange, options, placeholder, ...rest }: { value: string; onChange: (value: string) => void; options: Choice[]; placeholder?: string } & Omit<SelectHTMLAttributes<HTMLSelectElement>, "value" | "onChange">) {
  return (
    <span className="inp-wrap inp-wrap--select">
      <select {...rest} className="inp" value={value} onChange={(e) => onChange(e.target.value)}>
        {(placeholder !== undefined || !options.some((o) => o.value === value)) && <option value="">{placeholder ?? "—"}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

export function SelectField({ value, onChange, options, placeholder, disabled, ...field }: Base & { value: string; onChange: (value: string) => void; options: Choice[]; placeholder?: string; disabled?: boolean }) {
  return (
    <Field {...field}>
      {(a) => (
        <SelectInput id={a.id} value={value} options={options} placeholder={placeholder} disabled={disabled} aria-describedby={a.describedBy} aria-invalid={a.invalid} aria-required={a.required} onChange={onChange} />
      )}
    </Field>
  );
}

export function CheckField({ label, hint, checked, onChange, disabled, wide }: { label: string; hint?: string; checked: boolean; onChange: (on: boolean) => void; disabled?: boolean; wide?: boolean }) {
  return (
    <label className={"check" + (wide ? " fld--wide" : "") + (disabled ? " is-disabled" : "")}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="check__label">{label}</span>
        {hint && <span className="check__hint">{hint}</span>}
      </span>
    </label>
  );
}

/** The message on top of a form: what the server refused that is not about one field. */
export function FormAlert({ text }: { text: string | null }) {
  return text ? <p className="alert" role="alert" tabIndex={-1}>{text}</p> : null;
}
