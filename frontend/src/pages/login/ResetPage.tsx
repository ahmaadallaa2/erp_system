import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { setNewPassword } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { serverText } from "../../lib/serverText";
import { clearSession } from "../../lib/session";
import { useTitle } from "../../lib/useTitle";
import { useStage } from "../welcome/PublicStage";
import { LoginAlert, LoginButton, LoginField } from "./parts";
import "./login.css";

/** The page of the link in the e-mail: /reset-password#uid.token. */
export function ResetPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const page = useRef<HTMLElement>(null);
  const { busy } = useStage(page);
  const first = useRef<HTMLInputElement>(null);
  const second = useRef<HTMLInputElement>(null);
  const done = useRef<HTMLHeadingElement>(null);
  const [[uid, token]] = useState(() => window.location.hash.slice(1).split("."));
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [errors, setErrors] = useState({ password: "", again: "" });
  const [failure, setFailure] = useState("");
  const [loading, setLoading] = useState(false);
  const [state, setState] = useState<"form" | "dead" | "done">(uid && token ? "form" : "dead");
  useTitle(t("reset.title"));
  useEffect(() => busy(loading), [busy, loading]);
  // The secret is read, so it does not have to stay in the address or in the history of the browser.
  useEffect(() => void navigate("/reset-password", { replace: true }), [navigate]);
  useEffect(() => {
    if (state !== "form") done.current?.focus();
  }, [state]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (loading) return;
    const wrong = { password: password ? "" : t("login.err.passwordRequired"), again: again === password ? "" : t("profile.password.different") };
    setErrors(wrong);
    setFailure("");
    if (wrong.password || wrong.again) return (wrong.password ? first : second).current?.focus();
    setLoading(true);
    const answer = await setNewPassword(uid, token, password);
    setLoading(false);
    if (answer === "done") {
      clearSession(); // whoever was signed in here with the old one
      setState("done");
    } else if (answer === "dead") setState("dead");
    else if (typeof answer === "object") {
      setErrors({ password: serverText(t, answer.weak), again: "" });
      first.current?.focus();
    } else setFailure(t("login.err." + answer));
  };

  return (
    <main className="login" ref={page}>
      <div className="login__form" data-shape="word">
        {state === "form" ? (
          <>
            <h1 className="login-title">{t("reset.title")}</h1>
            <p className="login-subtitle">{t("reset.body")}</p>
            <form className="login-form" onSubmit={submit} noValidate>
              {failure && <LoginAlert>{failure}</LoginAlert>}
              <LoginField ref={first} id="new-password" label={t("users.password.new")} type="password" autoComplete="new-password" value={password} error={errors.password} hint={t("users.password.hint")} onChange={(v) => { setPassword(v); setErrors((x) => ({ ...x, password: "" })); }} />
              <LoginField ref={second} id="new-password-again" label={t("profile.password.again")} type="password" autoComplete="new-password" value={again} error={errors.again} onChange={(v) => { setAgain(v); setErrors((x) => ({ ...x, again: "" })); }} />
              <LoginButton loading={loading} label={t("reset.save")} busy={t("reset.saving")} />
            </form>
          </>
        ) : (
          <>
            <h1 className="login-title" ref={done} tabIndex={-1}>{t(`reset.${state}.title`)}</h1>
            <p className="login-subtitle">{t(`reset.${state}.body`)}</p>
            <Link className="login-btn" to={state === "done" ? "/login" : "/forgot-password"}>{t(`reset.${state}.go`)}</Link>
          </>
        )}
      </div>
    </main>
  );
}
