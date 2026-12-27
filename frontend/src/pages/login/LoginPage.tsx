import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router";
import { useI18n } from "../../lib/i18n";
import { useTitle } from "../../lib/useTitle";
import { LoginError, login, type LoginFailure } from "../../lib/auth";
import { getSession, saveSession } from "../../lib/session";
import { arrive } from "../../lib/arrival";
import { useStage } from "../welcome/PublicStage";
import { EMAIL_RE, LoginAlert, LoginButton, LoginField } from "./parts";
import "./login.css";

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
  const [loading, setLoading] = useState(false);
  const [emailError, setEmailError] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [failure, setFailure] = useState<LoginFailure | null>(null);

  useTitle(t("login.heading"));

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
          {failure && <LoginAlert>{t("login.err." + failure)}</LoginAlert>}

          <LoginField
            ref={emailRef}
            id="email"
            label={t("login.email")}
            type="email"
            autoComplete="username"
            placeholder={t("login.email.ph")}
            value={email}
            error={emailError}
            onChange={(v) => { setEmail(v); setEmailError(""); }}
          />
          <LoginField
            ref={passwordRef}
            id="password"
            label={t("login.password")}
            type="password"
            autoComplete="current-password"
            placeholder={t("login.password.ph")}
            value={password}
            error={passwordError}
            onChange={(v) => { setPassword(v); setPasswordError(""); setFailure(null); }}
          />

          <div className="login-row">
          <label className="login-check">
            <input type="checkbox" name="remember" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            <span className="login-check__box" aria-hidden="true">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <path d="M2.5 6.3l2.3 2.3 4.7-4.9" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <span>{t("login.remember")}</span>
          </label>
          <Link className="login-link" to="/forgot-password" state={{ email: email.trim() }}>{t("forgot.link")}</Link>
          </div>

          <LoginButton loading={loading} label={t("login.submit")} busy={t("login.loading")} />
        </form>

        <p className="login-help">{t("login.help")}</p>
      </div>
    </main>
  );
}
