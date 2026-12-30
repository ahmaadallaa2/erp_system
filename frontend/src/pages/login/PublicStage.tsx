import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Link, Outlet } from "react-router";
import { useI18n } from "../../lib/i18n";
import { getSession } from "../../lib/session";
import lockupAr from "../../../shared/assets/wethaq-lockup-ar.svg";
import lockupEn from "../../../shared/assets/wethaq-lockup-en.svg";
import picture from "../landing/assets/still/end-phone.webp";
import { openContext, releaseContext } from "../landing/context";
import type { Gate } from "./gate";
import "./stage.css";

/** What a page tells the scene beside it. Every one of them may be called when there is no scene. */
type Stage = Pick<Gate, "busy" | "refuse" | "accept">;

const StageContext = createContext<Stage | null>(null);

export function useStage(): Stage {
  const stage = useContext(StageContext);
  if (!stage) throw new Error("useStage must be used inside PublicStage");
  return stage;
}

const REDUCED = "(prefers-reduced-motion: reduce)";

function onReducedChange(changed: () => void) {
  const query = matchMedia(REDUCED);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
}

/**
 * What the pages of signing in share: the bar, and one scene that stays while the visitor goes from one to the other:
 * the seal and the thread of the public page (gate.ts). The pages are HTML beside it and never wait for it. three is
 * fetched only here, after the browser gave a WebGL2 context.
 */
export function PublicStage() {
  const { lang, t, toggleLang } = useI18n();
  // A signed-in user who opens /login is on the way to the dashboard: nothing to draw.
  const passing = !!getSession()?.access;

  const host = useRef<HTMLDivElement>(null);
  const place = useRef<HTMLDivElement>(null);
  const gate = useRef<Gate | null>(null);
  const [flat, setFlat] = useState(false);
  const still = useSyncExternalStore(onReducedChange, () => matchMedia(REDUCED).matches);

  const stage = useMemo<Stage>(() => ({
    busy: (on) => gate.current?.busy(on),
    refuse: () => gate.current?.refuse(),
    accept: () => gate.current?.accept(),
  }), []);

  useEffect(() => {
    if (flat || passing) return;
    // A canvas of its own for every run: after its context is released a canvas never gets a working one again,
    // and StrictMode runs this effect twice.
    const canvas = document.createElement("canvas");
    const gl = openContext(canvas);
    if (!gl) return setFlat(true);
    host.current!.append(canvas);
    let left = false;
    const fail = () => { if (!left) setFlat(true); };

    import("./gate").then(({ mountGate }) => {
      if (left) return;
      gate.current = mountGate(canvas, gl, { place: place.current!, still, onReady: () => canvas.classList.add("is-ready"), onLost: fail });
    }).catch(fail);

    return () => {
      left = true;
      gate.current?.dispose();
      gate.current = null;
      releaseContext(gl);
      canvas.remove();
    };
  }, [flat, passing, still]);

  // The form changes its side with the language. A frame later, because the direction of the page is set after this effect.
  useEffect(() => {
    const frame = requestAnimationFrame(() => gate.current?.fit());
    return () => cancelAnimationFrame(frame);
  }, [lang]);

  return (
    <div className="public">
      <header className="public__bar">
        <Link className="public__name" to="/welcome"><img src={lang === "ar" ? lockupAr : lockupEn} alt={t("app.name")} width={lang === "ar" ? 171 : 245} height="56" /></Link>
        <button className="public__lang" type="button" onClick={toggleLang} aria-label={(lang === "ar" ? "EN" : "AR") + ": " + t("login.switch")}>
          {lang === "ar" ? "EN" : "AR"}
        </button>
      </header>
      <div className="public__stage" aria-hidden="true">
        <div className="public__canvas" ref={host} />
        <div className="public__place" ref={place}>
          {flat && <img src={picture} alt="" />}
        </div>
      </div>
      <StageContext.Provider value={stage}>
        <Outlet />
      </StageContext.Provider>
    </div>
  );
}
