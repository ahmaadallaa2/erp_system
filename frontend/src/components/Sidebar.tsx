import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router";
import lockupAr from "../../shared/assets/wethaq-lockup-ar.svg";
import lockupEn from "../../shared/assets/wethaq-lockup-en.svg";
import mark from "../../shared/assets/wethaq-mark.svg";
import { useI18n } from "../lib/i18n";
import { enterModule, toggleModule, toggleRail, useMenu } from "../lib/menu";
import { useSlidingMark } from "../lib/useSlidingMark";
import { clearSession, type Session } from "../lib/session";
import { NavIcon } from "./NavIcon";
import { currentLink, modulesFor, type NavLeaf, type NavModule } from "./nav";

/** Below this width the menu is a bar at the top (dashboard.css), and it is never a strip of icons. */
const wide = window.matchMedia("(min-width: 1101px)");
const useWide = () =>
  useSyncExternalStore(
    (changed) => {
      wide.addEventListener("change", changed);
      return () => wide.removeEventListener("change", changed);
    },
    () => wide.matches
  );

/** The pages of a module, beside the strip of icons. `top` is where its icon is. */
interface Flyout {
  id: string;
  top: number;
}

/**
 * The menu, by module: a module opens and closes to show its pages, and only what the user's permissions open is there.
 * The whole menu narrows to a strip of icons, where a module opens its pages beside it. On narrow screens it is a bar
 * with a menu button. `onActive` runs when the item of the open page is pressed again.
 */
export function Sidebar({ session, active, onActive }: { session: Session; active: string; onActive?: () => void }) {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const [open, setOpen] = useState(false);
  const [flyout, setFlyout] = useState<Flyout | null>(null);
  const menu = useMenu();
  const rail = useWide() && menu.rail;
  const menuRef = useRef<HTMLButtonElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const flyRef = useRef<HTMLDivElement>(null);
  const user = session.user ?? {};
  const modules = useMemo(() => modulesFor(session.user), [session.user]);
  const current = currentLink(modules, active, pathname, search);
  const currentModule = modules.find((m) => current && m.items.includes(current))?.id;
  const name = user.name || user.full_name || user.email || "—";
  // An employee is better known by their work ("Sales manager") than by the account type.
  const work = (user.roles ?? []).filter((r) => !r.startsWith("AI")).map((r) => t("roles." + r));
  const role = user.user_type === "employee" && work.length ? work.join(t("ui.comma")) : user.user_type ? t("role." + user.user_type) : "";

  useLayoutEffect(() => enterModule(currentModule), [currentModule]);

  useSlidingMark("menu", navRef, '[aria-current="page"]', ["::before", "::after"], current?.href);

  /** The menu may be longer than the screen: the item of the open page is always in sight. */
  const inSight = () => navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });

  useEffect(() => {
    setOpen(false);
    setFlyout(null);
    inSight();
  }, [pathname, search, rail]);

  // The pages beside the strip close on a press anywhere else.
  useEffect(() => {
    if (!flyout) return;
    const away = (e: PointerEvent) => {
      if (!(e.target as Element).closest(".flyout, .navitem--module")) setFlyout(null);
    };
    const close = () => setFlyout(null);
    document.addEventListener("pointerdown", away);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", away);
      window.removeEventListener("resize", close);
    };
  }, [flyout]);

  // Near the end of the screen the list moves up until all of it shows.
  useLayoutEffect(() => {
    const box = flyRef.current;
    if (!box || !flyout) return;
    box.style.insetBlockStart = Math.max(8, Math.min(flyout.top, window.innerHeight - box.offsetHeight - 8)) + "px";
  }, [flyout]);

  const signOut = () => {
    clearSession();
    navigate("/login", { replace: true });
  };

  /** A page of a module, or with `module` the only page of one: then it stands in its place, under its own name. */
  const link = (item: NavLeaf, module?: NavModule) => (
    <Link
      key={item.href}
      className={"navitem" + (module ? "" : " navitem--sub")}
      to={item.href}
      title={module && rail ? t(item.labelKey) : undefined}
      aria-label={module && rail ? t(item.labelKey) : undefined}
      aria-current={item === current ? "page" : undefined}
      onClick={() => {
        setFlyout(null);
        if (item === current) onActive?.();
      }}
    >
      {module && <NavIcon id={module.id} className="navitem__icon" />}
      {!(module && rail) && <span className="navitem__label">{t(item.labelKey)}</span>}
    </Link>
  );

  return (
    <aside
      className={"sidebar" + (open ? " is-open" : "") + (rail ? " sidebar--rail" : "")}
      id="sidebar"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        if (flyout) {
          navRef.current?.querySelector<HTMLElement>(`[data-module="${flyout.id}"]`)?.focus();
          setFlyout(null);
        } else if (open) {
          setOpen(false);
          menuRef.current?.focus();
        }
      }}
    >
      <div className="sidebar__head">
        <div className="sidebar__logo">
          <img src={rail ? mark : lang === "ar" ? lockupAr : lockupEn} alt={t("app.name")} height={32} />
        </div>
        <button type="button" className="sidebar__fold" onClick={toggleRail} aria-expanded={!rail} aria-controls="main-nav" aria-label={t(rail ? "nav.expand" : "nav.collapse")} title={t(rail ? "nav.expand" : "nav.collapse")}>
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="3.5" width="14" height="13" rx="2" />
            <path d="M8 3.5v13" />
            <path d={rail ? "M11.5 8l2 2-2 2" : "M13.5 8l-2 2 2 2"} />
          </svg>
        </button>
      </div>
      <button ref={menuRef} type="button" className="sidebar__menu" aria-expanded={open} aria-controls="main-nav" onClick={() => setOpen((o) => !o)}>
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
          <path d={open ? "M5 5l10 10M15 5L5 15" : "M3.5 6h13M3.5 10h13M3.5 14h13"} />
        </svg>
        {t("nav.menu")}
      </button>

      <nav ref={navRef} className="nav" id="main-nav" aria-label={t("nav.main")} onScroll={() => flyout && setFlyout(null)}>
        {modules.map((m) => {
          if (m.items.length === 1) return link(m.items[0], m); // one page: nothing to open
          const label = t(m.labelKey);
          const shown = rail ? flyout?.id === m.id : menu.open.includes(m.id);
          return (
            <div className="nav-module" key={m.id}>
              <button
                type="button"
                className="navitem navitem--module"
                data-module={m.id}
                data-current={m.id === currentModule || undefined}
                aria-expanded={shown}
                aria-controls={"nav-" + m.id}
                aria-label={rail ? label : undefined}
                title={rail ? label : undefined}
                onClick={(e) => {
                  if (rail) setFlyout(shown ? null : { id: m.id, top: e.currentTarget.getBoundingClientRect().top });
                  else toggleModule(m.id);
                }}
              >
                <NavIcon id={m.id} className="navitem__icon" />
                {!rail && (
                  <>
                    <span className="navitem__label">{label}</span>
                    <svg className="navitem__chev" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M4 6l4 4 4-4" />
                    </svg>
                  </>
                )}
              </button>
              {rail ? (
                shown && (
                  <div ref={flyRef} className="flyout" id={"nav-" + m.id} role="group" aria-label={label}>
                    <p className="flyout__title">{label}</p>
                    {m.items.map((item) => link(item))}
                  </div>
                )
              ) : (
                <div className="nav-sub" id={"nav-" + m.id} role="group" aria-label={label} inert={!shown} onTransitionEnd={(e) => e.propertyName === "grid-template-rows" && shown && m.id === currentModule && inSight()}>
                  <div className="nav-sub__list">{m.items.map((item) => link(item))}</div>
                </div>
              )}
            </div>
          );
        })}
      </nav>

      <div className="user-card">
        <NavLink to="/profile" className="user-card__link" title={rail ? name : t("nav.profile")} aria-label={rail ? t("nav.profile") : undefined}>
          <span className="avatar" aria-hidden="true">{[...name][0]?.toUpperCase()}</span>
          <span className="user-card__text">
            <span className="user-card__name">{name}</span>
            {role && <span className="user-card__role">{role}</span>}
          </span>
        </NavLink>
        <button type="button" className="user-card__out" onClick={signOut} aria-label={t("nav.signOut")} title={t("nav.signOut")}>
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M8 3.5H5A1.5 1.5 0 0 0 3.5 5v10A1.5 1.5 0 0 0 5 16.5h3M12.5 6.5 16 10l-3.5 3.5M16 10H8" />
          </svg>
        </button>
      </div>
    </aside>
  );
}
