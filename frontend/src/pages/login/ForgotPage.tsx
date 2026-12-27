import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router";
import { askForLink, type LinkAnswer } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { useTitle } from "../../lib/useTitle";
import { useStage } from "../welcome/PublicStage";
import { EMAIL_RE, LoginAlert, LoginButton, LoginField } from "./parts";
import "./login.css";

/** Asks for the link that sets a new password (ADR-0017). The answer never says whether the address has an account. */
export function ForgotPage() {
  const { t, lang } = useI18n();
  const page = useRef<HTMLElement>(null);
  const { busy } = useStage(page);
  const field = useRef<HTMLInputElement>(null);
  const done = useRef<HTMLHeadingElement>(null);
  const [email, setEmail] = useState(((useLocation().state as { email?: string } | null)?.email ?? ""));
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [answer, setAnswer] = useState<LinkAnswer | null>(null);
  useTitle(t("forgot.title"));
  useEffect(() => busy(loading), [busy, loading]);
  useEffect(() => {
    if (answer === "sent") done.current?.focus();
  }, [answer]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (loading) return;
    const address = email.trim();
    const wrong = !address ? "login.err.emailRequired" : !EMAIL_RE.test(address) ? "login.err.emailInvalid" : "";
    setError(wrong && t(wrong));
    setAnswer(null);
    if (wrong) return field.current?.focus();
    setLoading(true);
    setAnswer(await askForLink(address, lang));
    setLoading(false);
  };

  return (
    <main className="login" ref={page}>
      <div className="login__form" data-shape="word">
        {answer === "sent" ? (
          <>
            <h1 className="login-title" ref={done} tabIndex={-1}>{t("forgot.sent.title")}</h1>
            <p className="login-subtitle">{t("forgot.sent.body", { email: email.trim() })}</p>
            <p className="login-help">{t("forgot.sent.hint")}</p>
          </>
        ) : (
          <>
            <h1 className="login-title">{t("forgot.title")}</h1>
            <p className="login-subtitle">{t("forgot.body")}</p>
            <form className="login-form" onSubmit={submit} noValidate>
              {answer && <LoginAlert>{t("forgot.err." + answer)}</LoginAlert>}
              <LoginField ref={field} id="email" label={t("login.email")} type="email" autoComplete="username" placeholder={t("login.email.ph")} value={email} error={error} onChange={(v) => { setEmail(v); setError(""); }} />
              <LoginButton loading={loading} label={t("forgot.send")} busy={t("forgot.sending")} />
            </form>
          </>
        )}
        <p className="login-help"><Link className="login-link" to="/login">{t("forgot.back")}</Link></p>
      </div>
    </main>
  );
}
