import { useEffect, useId, useMemo, useRef, useState } from "react";
import { API_BASE } from "../../lib/config";
import { readLogo } from "../../lib/context";
import { useI18n } from "../../lib/i18n";
import { useRemote } from "../../lib/useRemote";
import "./ui.css";

/** The API sends the address of a picture from the root of the server, with a signature that opens it for a day or two. */
export const pictureSrc = (path: string): string => new URL(path, new URL(API_BASE, window.location.href)).href;

/** A small picture beside a name; without one, the first letter of the name. */
export function Thumb({ path, name }: { path: string | null | undefined; name: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="thumb" aria-hidden="true">
      {path && !failed ? <img src={pictureSrc(path)} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} /> : name.trim().charAt(0)}
    </span>
  );
}

interface FieldProps {
  label: string;
  hint?: string;
  error?: string;
  /** The picture the record has. */
  path: string | null | undefined;
  /** A new file, null to remove the picture, or undefined for no change. */
  value: File | null | undefined;
  onChange: (value: File | null | undefined) => void;
  disabled?: boolean;
}

/** Chooses the picture of a record: it is shown at once, and sent when the form is saved. */
export function PictureField({ label, hint, error, path, value, onChange, disabled }: FieldProps) {
  const { t } = useI18n();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const chosen = useMemo(() => (value ? URL.createObjectURL(value) : null), [value]);
  useEffect(() => () => void (chosen && URL.revokeObjectURL(chosen)), [chosen]);
  const src = chosen ?? (path && value === undefined ? pictureSrc(path) : null);
  return (
    <div className="fld fld--wide picture-fld">
      <span className="picture-fld__view">{src ? <img src={src} alt={label} /> : <svg width="28" height="28" viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3.5" y="5.5" width="21" height="17" rx="3" /><circle cx="10" cy="11.5" r="2" /><path d="M4 20l6-5 4 3 5-5 5 5" /></svg>}</span>
      <div>
        <p className="fld__label" id={id}>{label} <span className="fld__opt">{t("ui.optional")}</span></p>
        {!disabled && (
          <div className="picture-fld__tools">
            <button type="button" className="btn btn--outline btn--small" aria-describedby={id} onClick={() => input.current?.click()}>{t(src ? "pic.change" : "pic.choose")}</button>
            {src && <button type="button" className="btn btn--plain btn--small" aria-describedby={id} onClick={() => onChange(path ? null : undefined)}>{t("pic.remove")}</button>}
          </div>
        )}
        <input ref={input} type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={(e) => { const file = e.target.files?.[0]; if (file) onChange(file); e.target.value = ""; }} />
        <p className="fld__hint">{hint ?? t("pic.hint")}</p>
        {error && <p className="fld__error" role="alert">{error}</p>}
      </div>
    </div>
  );
}

/** The logo of the company on a printed sheet. */
export function SheetLogo() {
  const { data } = useRemote<string | null>(readLogo, null);
  return data && <img className="sheet-logo" src={pictureSrc(data)} alt="" />;
}
