import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router";
import lockupAr from "../../shared/assets/wethaq-lockup-ar.svg";
import lockupEn from "../../shared/assets/wethaq-lockup-en.svg";
import { canOpen } from "../lib/access";
import { useI18n } from "../lib/i18n";
import { clearSession, type Session } from "../lib/session";
import { NavIcon } from "./NavIcon";
import { NAV_GROUPS } from "./nav";

/**
 * The menu: only the pages the user's permissions open. On narrow screens it is a bar with a menu button; the same
 * links open under it, with their labels. `onActive` runs when the item of the open page is pressed again.
 */
export function Sidebar({ session, active, onActive }: { session: Session; active: string; onActive?: () => void }) {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLButtonElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const user = session.user ?? {};
  const groups = NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((it) => canOpen(session.user, it.id)) })).filter((g) => g.items.length > 0);
  const name = user.name || user.full_name || user.email || "—";
  // An employee is better known by their work ("Sales manager") than by the account type.
  const work = (user.roles ?? []).filter((r) => !r.startsWith("AI")).map((r) => t("roles." + r));
  const role = user.user_type === "employee" && work.length ? work.join(t("ui.comma")) : user.user_type ? t("role." + user.user_type) : "";

  useEffect(() => {
    setOpen(false);
    // The menu may be longer than the screen: the open page's item is always in sight.
    navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }, [pathname]);

  const signOut = () => {
    clearSession();
    navigate("/login", { replace: true });
  };

  return (
    <aside
      className={"sidebar" + (open ? " is-open" : "")}
      id="sidebar"
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          setOpen(false);
          menuRef.current?.focus();
        }
      }}
    >
      <div className="sidebar__logo">
        <img src={lang === "ar" ? lockupAr : lockupEn} alt="Wethaq" height={32} />
      </div>
      <button ref={menuRef} type="button" className="sidebar__menu" aria-expanded={open} aria-controls="main-nav" onClick={() => setOpen((o) => !o)}>
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
          <path d={open ? "M5 5l10 10M15 5L5 15" : "M3.5 6h13M3.5 10h13M3.5 14h13"} />
        </svg>
        {t("nav.menu")}
      </button>

      <nav ref={navRef} className="nav" id="main-nav" aria-label={t("nav.main")}>
        {groups.map((g) => (
          <div className="nav-group" key={g.titleKey}>
            <p className="nav-group__title">{t(g.titleKey)}</p>
            {g.items.map((it) => (
              <Link key={it.id} className="navitem" to={it.href} aria-current={active === it.id ? "page" : undefined} onClick={() => active === it.id && onActive?.()}>
                <NavIcon id={it.id} className="navitem__icon" />
                <span className="navitem__label">{t(it.labelKey)}</span>
              </Link>
            ))}
          </div>
        ))}
      </nav>

      <div className="user-card">
        <NavLink to="/profile" className="user-card__link" title={t("nav.profile")}>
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
