import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useI18n } from "../../lib/i18n";
import lockupAr from "../../../shared/assets/wethaq-lockup-ar.svg";
import lockupEn from "../../../shared/assets/wethaq-lockup-en.svg";
import { BondCanvas } from "./BondCanvas";
import "./welcome.css";

/**
 * The public page about Wethaq, and the only one with 3D. All of its text is HTML over the canvas, so it reads and
 * works the same when there is no 3D: then the logo stands where the scene would be.
 */
export default function WelcomePage() {
  const { lang, t, toggleLang } = useI18n();
  const place = useRef<HTMLDivElement>(null);
  const [flat, setFlat] = useState(false);

  useEffect(() => {
    document.title = t("login.footer.product");
  }, [t]);

  return (
    <div className="welcome">
      {!flat && <BondCanvas place={place} onUnavailable={() => setFlat(true)} />}

      <div className="welcome__page">
        <header className="welcome__bar">
          <p className="welcome__name">{t("login.footer.product")}</p>
          <button className="welcome__lang" type="button" onClick={toggleLang} aria-label={(lang === "ar" ? "EN" : "AR") + ": " + t("login.switch")}>
            {lang === "ar" ? "EN" : "AR"}
          </button>
        </header>

        <main className="welcome__bond">
          <div className="welcome__text">
            <h1 className="welcome__title">
              <span>{t("login.title")}</span> <span className="welcome__accent">{t("login.accent")}</span>
            </h1>
            <p className="welcome__lead">{t("login.lead")}</p>
            <Link className="welcome__go" to="/login">{t("login.submit")}</Link>
          </div>
          <div className="welcome__place" ref={place}>
            {flat && <img src={lang === "ar" ? lockupAr : lockupEn} alt="" />}
          </div>
        </main>
      </div>
    </div>
  );
}
