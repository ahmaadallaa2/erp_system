import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { Link } from "react-router";
import { DEMO_URL, LOGIN_URL } from "../../lib/config";
import { useI18n } from "../../lib/i18n";
import { useTitle } from "../../lib/useTitle";
import lockupAr from "../../../shared/assets/wethaq-lockup-ar.svg";
import lockupEn from "../../../shared/assets/wethaq-lockup-en.svg";
import { LENGTH } from "./content";
import { openContext, releaseContext } from "./context";
import { STILLS } from "./images";
import "./landing.css";

const REDUCED = "(prefers-reduced-motion: reduce)";
function onReducedChange(changed: () => void) {
  const query = matchMedia(REDUCED);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
}

/** Lines that the light crosses one after the other. A line is never split into letters: Arabic letters are joined. */
const Lines = ({ of }: { of: string[] }) => <h2>{of.map((line, i) => <span key={i} data-lit="">{line} </span>)}</h2>;

/** Words that come one by one. */
const Said = ({ children }: { children: string }) => <>{children.split(" ").map((word, i) => <span key={i} data-say="">{word} </span>)}</>;

const Still = ({ name, alt }: { name: string; alt: string }) => (
  <picture className="land-act__flat">
    <source media="(max-aspect-ratio: 85/100)" srcSet={STILLS[name + "-phone"]} />
    <img src={STILLS[name + "-desktop"]} alt={alt} loading="lazy" />
  </picture>
);

/**
 * What Wethaq is, for a visitor: one thread runs through the page and ties a business together. The words are HTML; the
 * scene behind them is mounted by film.ts and moved by the scrollbar. Without 3D, or when the visitor wants no
 * movement, it is a page to read with a picture for each scene.
 */
export function LandingPage() {
  const { t, lang, toggleLang } = useI18n();
  const root = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const played = useRef(false);
  const [lost, setLost] = useState(false);
  const still = useSyncExternalStore(onReducedChange, () => matchMedia(REDUCED).matches);

  useTitle(t("land.title"));
  // The next page starts at its top.
  useEffect(() => () => window.scrollTo({ top: 0, behavior: "instant" }), []);

  // The words are other elements in the other language, so the film starts again over them, at the same place.
  useEffect(() => {
    const page = root.current!, ask = new URLSearchParams(location.search);
    const flat = () => { page.dataset.mode = "flat"; };
    if (still || lost || ask.has("flat")) return flat();
    // A canvas of its own for every run: after its context is released a canvas never gets a working one again,
    // and StrictMode runs this effect twice.
    const canvas = document.createElement("canvas");
    const gl = openContext(canvas);
    if (!gl) return flat();
    host.current!.prepend(canvas);
    let left = false, leave = () => {};
    import("./film").then(({ mountFilm }) => {
      if (left) return;
      const opening = !played.current && scrollY < 40 && !ask.has("skip");
      played.current = true;
      leave = mountFilm(page, canvas, gl, { opening, onLost: () => setLost(true) });
    }).catch(() => { if (!left) setLost(true); });
    return () => {
      left = true;
      leave();
      releaseContext(gl);
      canvas.remove();
    };
  }, [lang, still, lost]);

  const demo = { href: DEMO_URL || "#demo", "data-demo": "" };
  const language = (
    <button type="button" className="land-plain land-plain--lang" onClick={toggleLang} aria-label={(lang === "ar" ? "EN" : "AR") + ": " + t("login.switch")}>{lang === "ar" ? "EN" : "AR"}</button>
  );
  const step = (name: string, show: string) => (
    <div className="land-act land-act--side" data-show={show}><Lines of={[t(`land.${name}`)]} /><p data-fade="">{t(`land.${name}.body`)}</p></div>
  );

  return (
    <div className="land" dir="rtl" data-lang={lang} ref={root}>
      <div className="land-stage" aria-hidden="true" ref={host}>
        <picture className="land-stage__flat">
          <source media="(max-aspect-ratio: 85/100)" srcSet={STILLS["hero-phone"]} />
          <img src={STILLS["hero-desktop"]} alt="" loading="lazy" />
        </picture>
      </div>

      <header className="land-top" data-after="">
        <span className="land-top__name"><img src={lang === "ar" ? lockupAr : lockupEn} alt={t("app.name")} width={lang === "ar" ? 171 : 245} height="56" /></span>
        <div className="land-top__side">
          {language}
          <Link className="land-plain" to={LOGIN_URL}>{t("login.submit")}</Link>
          <a className="land-go land-go--small" {...demo}>{t("land.demo")}</a>
        </div>
      </header>

      <main key={lang}>
        <section className="land-hero">
          <h1 className="land-hero__title"><span data-line="">{t("land.hero.1")}</span> <span data-line="">{t("land.hero.2")}</span></h1>
          <p className="land-hero__lead" data-after="">{t("land.hero.lead")}</p>
          <div className="land-hero__do">
            <a className="land-go" data-after="" {...demo}>{t("land.demo")}</a>
            <p className="land-sample" data-after="">{t("land.sample")}</p>
          </div>
        </section>

        {/* One screen that stays in the window, while the scrolling of the film moves the thread behind it. */}
        <div className="land-film" style={{ "--length": LENGTH } as CSSProperties}>
          <span className="land-film__end" id="demo" />
          <div className="land-film__screen">
            <section className="land-scene" aria-label={t("land.a11y.mess")}>
              <Still name="mess" alt={t("land.alt.mess")} />
              <div className="land-act land-act--side land-act--mess" data-show="1.45,2.55"><Lines of={[t("land.mess.1"), t("land.mess.2")]} /><p data-fade="">{t("land.mess.body")}</p></div>
              <div className="land-act land-act--under" data-show="3.4,4.4"><Lines of={[t("land.tied")]} /><p data-fade="">{t("land.tied.body")}</p></div>
            </section>

            <section className="land-scene" aria-label={t("land.a11y.deal")}>
              <Still name="deal" alt={t("land.alt.deal")} />
              {step("quotation", "4.94,5.6")}
              {step("invoice", "6.04,6.7")}
              {step("stock", "7.14,7.8")}
              {step("receipt", "8.24,9.05")}
              <p className="land-act land-act--deal" data-show="4.95,9.05"><strong>{t("land.deal.amount")}</strong> <span>{t("land.deal")}</span></p>
            </section>

            <section className="land-scene" aria-label={t("nav.assistant")}>
              <Still name="ask" alt={t("land.alt.ask")} />
              <div className="land-ask" data-anchor="ask">
                <p className="land-ask__name land-act" data-show="9.95,13.1">{t("nav.assistant")}</p>
                <h2 className="land-ask__words land-act" data-show="10.05,13.1"><Said>{t("land.ask.q")}</Said></h2>
              </div>
              <div className="land-act land-act--answer" data-show="11.88,13.1">
                <p className="land-answer"><Said>{t("land.ask.a1")}</Said> <b><Said>{t("land.ask.a2")}</Said></b> <Said>{t("land.ask.a3")}</Said></p>
                <p className="land-source" data-fade="">{t("land.ask.source")}</p>
              </div>
              <div className="land-marks land-act" data-show="12.15,13.1" aria-hidden="true">
                <span data-anchor="first">{t("land.month.9")}</span><span data-anchor="month3">{t("land.month.12")}</span><span data-anchor="month6">{t("land.month.3")}</span>
                <span data-anchor="month10" className="far">{t("land.month.7")}</span><span data-anchor="months">{t("land.month.8")}</span>
                <b data-anchor="peak">1,006,430</b><b data-anchor="last" className="below">705,313</b>
              </div>
            </section>

            <section className="land-scene" aria-label={t("land.a11y.next")}>
              <Still name="next" alt={t("land.alt.next")} />
              <div className="land-act land-act--side land-act--dash" data-show="13.9,14.75"><Lines of={[t("land.dash")]} /><p data-fade="">{t("land.dash.body")}</p></div>
              <div className="land-act land-act--side land-act--next" data-show="15.2,16.7"><Lines of={[t("land.next.1"), t("land.next.2")]} /><p data-fade="">{t("land.next.body")}</p></div>
              <div className="land-marks land-act" data-show="15.3,16.7"><b data-anchor="today" className="today">{t("dv.today")}</b></div>
              <div className="land-marks land-act" data-show="15.9,16.7"><b data-anchor="range">{t("land.next.range")}</b></div>
            </section>

            <section className="land-scene land-scene--end" aria-label={t("land.demo")}>
              <Still name="end" alt={t("land.alt.end")} />
              <h2 className="land-act land-act--end" data-show="17.85,0"><span data-lit="">{t("land.end")}</span></h2>
              <a className="land-seal land-act" data-show="18.12,0" {...demo}><span className="land-go">{t("land.demo")}</span></a>
              <div className="land-act land-act--foot" data-show="18.2,0"><p>{t("land.foot")}</p>{language}</div>
            </section>
          </div>
        </div>
      </main>

      <button type="button" className="land-skip">{t("land.skip")}</button>
    </div>
  );
}
