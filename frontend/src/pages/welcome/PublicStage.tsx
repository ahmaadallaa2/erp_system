import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { Link, Outlet, useLocation } from "react-router";
import { useI18n } from "../../lib/i18n";
import { getSession } from "../../lib/session";
import lockupAr from "../../../shared/assets/wethaq-lockup-ar.svg";
import lockupEn from "../../../shared/assets/wethaq-lockup-en.svg";
import type { SceneHandle } from "./scene";
import type { Chapter, Shape } from "./scene/chapters";
import { openContext, releaseContext } from "./scene/context";
import "./stage.css";

interface Stage {
  /** There is no 3D: the logo stands in its place. */
  flat: boolean;
  /** The page shown now: the columns follow its `data-shape` sections. */
  show: (page: HTMLElement) => void;
  /** Waves run over the field while the page waits for the server. */
  busy: (on: boolean) => void;
}

const StageContext = createContext<Stage | null>(null);

/** Puts the page of `ref` beside the scene. */
export function useStage(ref: RefObject<HTMLElement | null>): Stage {
  const stage = useContext(StageContext);
  if (!stage) throw new Error("useStage must be used inside PublicStage");
  const { show } = stage;
  useEffect(() => {
    if (ref.current) show(ref.current);
  }, [ref, show]);
  return stage;
}

const chaptersOf = (page: HTMLElement | null): Chapter[] =>
  [...(page?.querySelectorAll<HTMLElement>("[data-shape]") ?? [])].map((element) => ({ element, shape: element.dataset.shape as Shape }));

const REDUCED = "(prefers-reduced-motion: reduce)";

function onReducedChange(changed: () => void) {
  const query = matchMedia(REDUCED);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
}

/**
 * What the public pages share: the bar, and one scene that stays while the visitor goes from the welcome page to the
 * login page. The pages are HTML beside it and never wait for it. three is fetched only here, after the browser gave
 * a WebGL2 context.
 */
export function PublicStage() {
  const { lang, t, toggleLang } = useI18n();
  const { pathname } = useLocation();
  const welcome = pathname === "/welcome";
  // A signed-in user who opens /login is on the way to the dashboard: nothing to draw.
  const passing = !welcome && !!getSession()?.access;

  const host = useRef<HTMLDivElement>(null);
  const place = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLElement | null>(null);
  const scene = useRef<SceneHandle | null>(null);
  const opening = useRef(welcome);
  const [flat, setFlat] = useState(false);
  /** The text comes first: the scene starts after a page is there. */
  const [shown, setShown] = useState(false);
  const still = useSyncExternalStore(onReducedChange, () => matchMedia(REDUCED).matches);

  const show = useCallback((element: HTMLElement) => {
    page.current = element;
    setShown(true);
    scene.current?.show(chaptersOf(element));
  }, []);
  const busy = useCallback((on: boolean) => scene.current?.busy(on), []);
  const stage = useMemo(() => ({ flat, show, busy }), [flat, show, busy]);

  useEffect(() => {
    if (!shown || flat || passing) return;
    // A canvas of its own for every run: after its context is released a canvas never gets a working one again,
    // and StrictMode runs this effect twice.
    const canvas = document.createElement("canvas");
    const gl = openContext(canvas);
    if (!gl) {
      setFlat(true);
      return;
    }
    host.current!.append(canvas);
    let left = false;
    const fail = () => !left && setFlat(true);

    import("./scene").then(({ mountScene }) => {
      if (left) return;
      scene.current = mountScene(canvas, gl, {
        place: place.current!,
        chapters: chaptersOf(page.current),
        opening: opening.current,
        still,
        onReady: () => canvas.classList.add("is-ready"),
        onLost: fail,
      });
    }).catch(fail);

    return () => {
      left = true;
      scene.current?.dispose();
      scene.current = null;
      releaseContext(gl);
      canvas.remove();
    };
  }, [shown, flat, passing, still]);

  return (
    <div className={"public " + (welcome ? "public--welcome" : "public--login")}>
      <header className="public__bar">
        {welcome ? <p className="public__name">{t("login.footer.product")}</p> : <Link className="public__name" to="/welcome">{t("login.footer.product")}</Link>}
        <button className="public__lang" type="button" onClick={toggleLang} aria-label={(lang === "ar" ? "EN" : "AR") + ": " + t("login.switch")}>
          {lang === "ar" ? "EN" : "AR"}
        </button>
      </header>
      <div className="public__stage" aria-hidden="true">
        <div className="public__canvas" ref={host} />
        <div className="public__place" ref={place}>
          {flat && <img src={lang === "ar" ? lockupAr : lockupEn} alt="" />}
        </div>
      </div>
      <StageContext.Provider value={stage}>
        <Outlet />
      </StageContext.Provider>
    </div>
  );
}
