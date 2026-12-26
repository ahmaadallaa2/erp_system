import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useI18n } from "../../lib/i18n";
import lockupAr from "../../../shared/assets/wethaq-lockup-ar.svg";
import lockupEn from "../../../shared/assets/wethaq-lockup-en.svg";
import { BondCanvas } from "./BondCanvas";
import "./welcome.css";

/** The modules of the ERP, by their names in the menu (components/nav.ts). Only what works today. */
const MODULES = ["nav.sales", "nav.purchases", "nav.inventory", "nav.accounting", "nav.reports", "nav.assistant"];

/**
 * The public page about Wethaq, and the only one with 3D. All of its text is HTML over the canvas, so it reads and
 * works the same when there is no 3D: then the logo stands where the scene would be.
 */
export default function WelcomePage() {
  const { lang, t, toggleLang } = useI18n();
  const place = useRef<HTMLDivElement>(null);
  const chapters = useRef<HTMLElement>(null);
  const [flat, setFlat] = useState(false);

  useEffect(() => {
    document.title = t("login.footer.product");
  }, [t]);

  // The next page starts at its top.
  useEffect(() => () => window.scrollTo({ top: 0, behavior: "instant" }), []);

  return (
    <div className="welcome">
      <header className="welcome__bar">
        <p className="welcome__name">{t("login.footer.product")}</p>
        <button className="welcome__lang" type="button" onClick={toggleLang} aria-label={(lang === "ar" ? "EN" : "AR") + ": " + t("login.switch")}>
          {lang === "ar" ? "EN" : "AR"}
        </button>
      </header>

      <div className="welcome__stage" aria-hidden="true">
        {!flat && <BondCanvas place={place} chapters={chapters} onUnavailable={() => setFlat(true)} />}
        <div className="welcome__place" ref={place}>
          {flat && <img src={lang === "ar" ? lockupAr : lockupEn} alt="" />}
        </div>
      </div>

      <main ref={chapters}>
        <section className="welcome__scene" data-shape="word">
          <h1 className="welcome__title">
            <span>{t("login.title")}</span> <span className="welcome__accent">{t("login.accent")}</span>
          </h1>
          <p className="welcome__lead">{t("login.lead")}</p>
          <Link className="welcome__go" to="/login">{t("login.submit")}</Link>
          <a className="welcome__next" href="#ask" aria-label={t("welcome.ask.title")}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M5 9l7 7 7-7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </a>
        </section>

        <section className="welcome__scene" id="ask" data-shape="chart">
          <h2 className="welcome__heading">{t("welcome.ask.title")}</h2>
          <p className="welcome__lead">{t("welcome.ask.body")}</p>
          {!flat && <p className="welcome__note" aria-hidden="true">{t("welcome.ask.note")}</p>}
        </section>

        <section className="welcome__scene" data-shape="word">
          <ul className="welcome__modules">
            {MODULES.map((key) => <li key={key}>{t(key)}</li>)}
          </ul>
          <Link className="welcome__go" to="/login">{t("login.submit")}</Link>
        </section>
      </main>
    </div>
  );
}
