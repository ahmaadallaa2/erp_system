import { useEffect, useRef, useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router";
import { useI18n } from "../../lib/i18n";
import { LoginError, login, type LoginFailure } from "../../lib/auth";
import { getSession, saveSession } from "../../lib/session";
import lockupAr from "../../../shared/assets/wethaq-lockup-ar.svg";
import lockupEn from "../../../shared/assets/wethaq-lockup-en.svg";
import "./login.css";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Sign-in page (Figma login frames, AR and EN). On success the session is saved and the user goes to the dashboard. */
export function LoginPage() {
  const { lang, t, toggleLang } = useI18n();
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
      saveSession(session, remember);
      navigate("/", { replace: true });
    } catch (err) {
      setLoading(false);
      setFailure(err instanceof LoginError ? err.reason : "network");
      setPassword("");
      passwordRef.current?.focus();
    }
  };

  return (
    <div className="login-layout">
      <aside className="login-brand">
        <img className="login-brand__logo" src={lang === "ar" ? lockupAr : lockupEn} alt="Wethaq" height={56} />
        <div className="login-brand__body">
          <p className="login-pill">
            <span className="login-pill__dot" aria-hidden="true" />
            <span>{t("login.pill")}</span>
          </p>
          <p className="login-brand__title">
            <span>{t("login.title")}</span>
            <span className="login-brand__accent">{t("login.accent")}</span>
          </p>
          <p className="login-brand__lead">{t("login.lead")}</p>
        </div>
        <footer className="login-brand__footer">
          <span>{t("login.footer.product")}</span>
          <span>{t("login.footer.copy")}</span>
        </footer>
      </aside>

      <main className="login-panel">
        <header className="login-topbar">
          <p className="login-topbar__status">
            <span className="login-topbar__dot" aria-hidden="true" />
            <span>{t("login.status")}</span>
          </p>
          <button className="login-lang" type="button" onClick={toggleLang} aria-label={(lang === "ar" ? "EN" : "AR") + ": " + t("login.switch")}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>{lang === "ar" ? "EN" : "AR"}</span>
          </button>
        </header>

        <div className="login-panel__center">
          <div className="login-form-wrap">
            <h1 className="login-title">{t("login.heading")}</h1>
            <p className="login-subtitle">{t("login.subtitle")}</p>

            <form className="login-form" onSubmit={submit} noValidate>
              {failure && (
                <p className="login-alert" role="alert">
                  {t("login.err." + failure)}
                </p>
              )}

              <div className="login-field">
                <div className="login-field__head">
                  <label className="login-field__label" htmlFor="email">{t("login.email")}</label>
                </div>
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
                <div className="login-field__head">
                  <label className="login-field__label" htmlFor="password">{t("login.password")}</label>
                  <span className="login-link" aria-disabled="true">{t("login.forgot")}</span>
                </div>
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
                    <path d="M2.5 6.3l2.3 2.3 4.7-4.9" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
                <span>{t("login.remember")}</span>
              </label>

              <button className="login-btn" type="submit" aria-disabled={loading} data-loading={loading} aria-busy={loading}>
                <span className="login-btn__label">{t(loading ? "login.loading" : "login.submit")}</span>
                <span className="login-btn__icon" aria-hidden="true">
                  <svg className="login-btn__arrow" width="16" height="16" viewBox="0 0 16 16" fill="none">
                    <path d="M3 8h10M9 4l4 4-4 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <span className="login-btn__spinner" />
                </span>
              </button>
            </form>
            {/* The button stays focusable while signing in (aria-disabled), so say what is happening. */}
            <p className="sr-only" role="status">{loading ? t("login.loading") : ""}</p>

            <p className="login-help">{t("login.help")}</p>
          </div>
        </div>
      </main>
    </div>
  );
}
