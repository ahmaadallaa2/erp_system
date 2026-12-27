import { forwardRef, useImperativeHandle, useRef, useState, type ReactNode } from "react";
import { useI18n } from "../../lib/i18n";

/* The fields and the button that the pages before signing in share. */

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface FieldProps {
  id: string;
  label: string;
  type: "email" | "password";
  autoComplete: string;
  placeholder?: string;
  value: string;
  error: string;
  hint?: string;
  onChange: (value: string) => void;
}

/** One field. A password can be shown with the button in it. */
export const LoginField = forwardRef<HTMLInputElement, FieldProps>(function LoginField({ id, label, type, autoComplete, placeholder, value, error, hint, onChange }, ref) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const [show, setShow] = useState(false);
  useImperativeHandle(ref, () => input.current!, []);
  const described = error ? id + "-error" : hint ? id + "-hint" : undefined;
  return (
    <div className="login-field">
      <label className="login-field__label" htmlFor={id}>{label}</label>
      <div className="login-input" data-invalid={error ? "true" : undefined}>
        <input
          ref={input}
          id={id}
          name={id}
          type={show ? "text" : type}
          inputMode={type === "email" ? "email" : undefined}
          autoComplete={autoComplete}
          dir="auto"
          placeholder={placeholder}
          value={value}
          aria-required="true"
          aria-invalid={error ? true : undefined}
          aria-describedby={described}
          onChange={(e) => onChange(e.target.value)}
        />
        {type === "password" && (
          <button
            className="login-input__toggle"
            type="button"
            aria-pressed={show}
            aria-label={t("login.show")}
            onClick={() => {
              setShow((s) => !s);
              input.current?.focus();
            }}
          >
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="M1.7 10S4.6 4.6 10 4.6 18.3 10 18.3 10 15.4 15.4 10 15.4 1.7 10 1.7 10Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
              <circle cx="10" cy="10" r="2.4" stroke="currentColor" strokeWidth="1.5" />
            </svg>
          </button>
        )}
      </div>
      {error ? <p className="login-field__error" id={id + "-error"}>{error}</p> : hint ? <p className="login-field__hint" id={id + "-hint"}>{hint}</p> : null}
    </div>
  );
});

/** The button stays focusable while the server answers (aria-disabled), so what happens is said beside it. */
export function LoginButton({ loading, label, busy }: { loading: boolean; label: string; busy: string }) {
  return (
    <>
      <button className="login-btn" type="submit" aria-disabled={loading} data-loading={loading} aria-busy={loading}>
        <span className="login-btn__label">{loading ? busy : label}</span>
        <span className="login-btn__spinner" aria-hidden="true" />
      </button>
      <p className="sr-only" role="status">{loading ? busy : ""}</p>
    </>
  );
}

export const LoginAlert = ({ children }: { children: ReactNode }) => <p className="login-alert" role="alert">{children}</p>;
