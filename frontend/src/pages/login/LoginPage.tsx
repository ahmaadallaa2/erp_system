import { useEffect, useRef, useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router";
import { useI18n } from "../../lib/i18n";
import { LoginError, login, type LoginFailure } from "../../lib/auth";
import { getSession, saveSession } from "../../lib/session";
import { arrive } from "../../lib/arrival";
import { useStage } from "../welcome/PublicStage";
import "./login.css";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Sign-in page, beside the scene it shares with the welcome page (PublicStage). The form is ready at once and never
 * waits for the scene. On success the session is saved and the user goes to the dashboard.
 */
export function LoginPage() {
  const { t } = useI18n();
  const pageRef = useRef<HTMLElement>(null);
  const { busy } = useStage(pageRef);
  const navigate = useNavigate();
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [emailError, setEmailError] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [failure, setFailure] = useState<LoginFailure | null>(null);

  useEffect(() => {
    document.title = t("login.heading") + " · Wethaq";
  }, [t]);

  // Waves run over the field while the server answers. They add no time to it.
  useEffect(() => {
    busy(loading);
  }, [busy, loading]);

  // Already signed in: skip the form.
  if (getSession()?.access) return <Navigate to="/" replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setFailure(null);
    const trimmed = email.trim();
    const eErr = !trimmed ? "login.err.emailRequired" : !EMAIL_RE.test(trimmed) ? "login.err.emailInvalid" : "";
    const pErr = !password ? "login.err.passwordRequired" : "";
    setEmailError(eErr ? t(eErr) : "");
    setPasswordError(pErr ? t(pErr) : "");
    if (eErr || pErr) {
      (eErr ? emailRef : passwordRef).current?.focus();
      return;
    }
    setLoading(true);
    try {
      const session = await login(trimmed, password);
      arrive(() => {
        saveSession(session, remember);
        navigate("/", { replace: true, flushSync: true });
      });
    } catch (err) {
      setLoading(false);
      setFailure(err instanceof LoginError ? err.reason : "network");
      setPassword("");
      passwordRef.current?.focus();
    }
  };

  return (
    <main className="login" ref={pageRef}>
      <div className="login__form" data-shape="word">
        <h1 className="login-title">{t("login.heading")}</h1>
        <p className="login-subtitle">{t("login.subtitle")}</p>

        <form className="login-form" onSubmit={submit} noValidate>
          {failure && (
            <p className="login-alert" role="alert">
              {t("login.err." + failure)}
            </p>
          )}

          <div className="login-field">
            <label className="login-field__label" htmlFor="email">{t("login.email")}</label>
            <div className="login-input" data-invalid={emailError ? "true" : undefined}>
              <input
                ref={emailRef}
                id="email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="username"
                dir="auto"
                placeholder={t("login.email.ph")}
                value={email}
                aria-required="true"
                aria-invalid={emailError ? true : undefined}
                aria-describedby={emailError ? "email-error" : undefined}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (emailError) setEmailError("");
                }}
              />
            </div>
            {emailError && <p className="login-field__error" id="email-error">{emailError}</p>}
          </div>

          <div className="login-field">
            <label className="login-field__label" htmlFor="password">{t("login.password")}</label>
            <div className="login-input" data-invalid={passwordError ? "true" : undefined}>
              <input
                ref={passwordRef}
                id="password"
                name="password"
                type={show ? "text" : "password"}
                autoComplete="current-password"
                dir="auto"
                placeholder={t("login.password.ph")}
                value={password}
                aria-required="true"
                aria-invalid={passwordError ? true : undefined}
                aria-describedby={passwordError ? "password-error" : undefined}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (passwordError) setPasswordError("");
                  if (failure) setFailure(null);
                }}
              />
              <button
                className="login-input__toggle"
                type="button"
                aria-pressed={show}
                aria-label={t("login.show")}
                onClick={() => {
                  setShow((s) => !s);
                  passwordRef.current?.focus();
                }}
              >
                <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="M1.7 10S4.6 4.6 10 4.6 18.3 10 18.3 10 15.4 15.4 10 15.4 1.7 10 1.7 10Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                  <circle cx="10" cy="10" r="2.4" stroke="currentColor" strokeWidth="1.5" />
                </svg>
              </button>
            </div>
            {passwordError && <p className="login-field__error" id="password-error">{passwordError}</p>}
          </div>

          <label className="login-check">
            <input type="checkbox" name="remember" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            <span className="login-check__box" aria-hidden="true">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <path d="M2.5 6.3l2.3 2.3 4.7-4.9" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <span>{t("login.remember")}</span>
          </label>

          <button className="login-btn" type="submit" aria-disabled={loading} data-loading={loading} aria-busy={loading}>
            <span className="login-btn__label">{t(loading ? "login.loading" : "login.submit")}</span>
            <span className="login-btn__spinner" aria-hidden="true" />
          </button>
        </form>
        {/* The button stays focusable while signing in (aria-disabled), so say what is happening. */}
        <p className="sr-only" role="status">{loading ? t("login.loading") : ""}</p>

        <p className="login-help">{t("login.help")}</p>
      </div>
    </main>
  );
}
