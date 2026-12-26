import { useEffect, useRef } from "react";
import { Link } from "react-router";
import { useI18n } from "../../lib/i18n";
import { useStage } from "./PublicStage";
import "./welcome.css";

/** The modules of the ERP, by their names in the menu (components/nav.ts). Only what works today. */
const MODULES = ["nav.sales", "nav.purchases", "nav.inventory", "nav.accounting", "nav.reports", "nav.assistant"];

/** What Wethaq is, for a visitor. All of its text is HTML beside the scene of PublicStage. */
export function WelcomePage() {
  const { t } = useI18n();
  const page = useRef<HTMLElement>(null);
  const { flat } = useStage(page);

  useEffect(() => {
    document.title = t("login.footer.product");
  }, [t]);

  // The next page starts at its top.
  useEffect(() => () => window.scrollTo({ top: 0, behavior: "instant" }), []);

  return (
    <main ref={page}>
      <section className="welcome__scene" data-shape="word">
        <h1 className="welcome__title">
          <span>{t("login.title")}</span> <span className="welcome__accent">{t("login.accent")}</span>
        </h1>
        <p className="public__lead">{t("login.lead")}</p>
        <Link className="public__go" to="/login">{t("login.submit")}</Link>
        <a className="welcome__next" href="#ask" aria-label={t("welcome.ask.title")}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M5 9l7 7 7-7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </a>
      </section>

      <section className="welcome__scene" id="ask" data-shape="chart">
        <h2 className="public__heading">{t("welcome.ask.title")}</h2>
        <p className="public__lead">{t("welcome.ask.body")}</p>
        {!flat && <p className="welcome__note" aria-hidden="true">{t("welcome.ask.note")}</p>}
      </section>

      <section className="welcome__scene" data-shape="options">
        <h2 className="public__heading">{t("welcome.decide.title")}</h2>
        <p className="public__lead">{t("welcome.decide.body")}</p>
        {!flat && <p className="welcome__note" aria-hidden="true">{t("welcome.ask.note")}</p>}
      </section>

      <section className="welcome__scene" data-shape="word">
        <ul className="welcome__modules">
          {MODULES.map((key) => <li key={key}>{t(key)}</li>)}
        </ul>
        <Link className="public__go" to="/login">{t("login.submit")}</Link>
      </section>
    </main>
  );
}
