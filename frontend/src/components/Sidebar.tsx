import lockupAr from "../../shared/assets/wethaq-lockup-ar.svg";
import lockupEn from "../../shared/assets/wethaq-lockup-en.svg";
import { useNavigate } from "react-router";
import { navRoute } from "../lib/routes";
import { canOpen } from "../lib/access";
import { useI18n } from "../lib/i18n";
import { clearSession, type Session } from "../lib/session";

interface NavEntry {
  id: string;
  labelKey: string;
  href: string;
  icon: string; // static SVG inner markup
}

const GROUPS: { titleKey: string; items: NavEntry[] }[] = [
  {
    titleKey: "nav.g.main",
    items: [
      { id: "dashboard", labelKey: "nav.dashboard", href: "top", icon: '<rect x="3" y="3" width="6.5" height="6.5" rx="1.5"/><rect x="10.5" y="3" width="6.5" height="6.5" rx="1.5"/><rect x="3" y="10.5" width="6.5" height="6.5" rx="1.5"/><rect x="10.5" y="10.5" width="6.5" height="6.5" rx="1.5"/>' },
      { id: "assistant", labelKey: "nav.assistant", href: "ask", icon: '<path d="M10 3l1.4 4.1L15.5 8.5l-4.1 1.4L10 14l-1.4-4.1L4.5 8.5l4.1-1.4L10 3z"/><path d="M15.5 13.5l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z"/>' },
    ],
  },
  {
    titleKey: "nav.g.ops",
    items: [
      { id: "sales", labelKey: "nav.sales", href: "sales", icon: '<path d="M5 3h10v14l-1.7-1.2L11.7 17 10 15.8 8.3 17l-1.6-1.2L5 17V3z"/><path d="M8 7h4M8 10h4"/>' },
      { id: "purchases", labelKey: "nav.purchases", href: "purchases", icon: '<path d="M3 4h2l1.6 8.2a1.5 1.5 0 0 0 1.5 1.3h6a1.5 1.5 0 0 0 1.47-1.2L17 7H5.4"/><circle cx="8.5" cy="16" r="1"/><circle cx="14" cy="16" r="1"/>' },
      { id: "transactions", labelKey: "nav.transactions", href: "transactions", icon: '<path d="M5 3.5h7l3 3V16.5H5z"/><path d="M8 10h4M8 13h4"/>' },
      { id: "inventory", labelKey: "nav.inventory", href: "inventory", icon: '<path d="M3 6.5l7-3.5 7 3.5-7 3.5-7-3.5zM3 6.5V14l7 3.5 7-3.5V6.5M10 10v7.5"/>' },
    ],
  },
  {
    titleKey: "nav.g.accounts",
    items: [
      { id: "accounting", labelKey: "nav.accounting", href: "pnl", icon: '<rect x="4.5" y="2.5" width="11" height="15" rx="1.5"/><path d="M7 6h6M7.5 10h.01M10 10h.01M12.5 10h.01M7.5 13h.01M10 13h.01M12.5 13h.01"/>' },
    ],
  },
];

interface Props {
  session: Session;
  active: string;
  onNavigate: (id: string, target: string) => void;
  onOpenAssistant: () => void;
}

export function Sidebar({ session, active, onNavigate, onOpenAssistant }: Props) {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const user = session.user ?? {};
  const signOut = () => {
    clearSession();
    navigate("/login", { replace: true });
  };
  // Only the pages the user's roles open; a group left without items goes too.
  const groups = GROUPS.map((g) => ({ ...g, items: g.items.filter((it) => canOpen(session.user, it.id)) })).filter((g) => g.items.length > 0);
  const name = user.name || user.full_name || user.email || "—";

  return (
    <aside className="sidebar" id="sidebar">
      <div className="sidebar__logo">
        <img src={lang === "ar" ? lockupAr : lockupEn} alt="Wethaq" height={32} />
      </div>

      <nav className="nav" aria-label={t("nav.main")}>
        {groups.map((g) => (
          <div className="nav-group" key={g.titleKey}>
            <p className="nav-group__title">{t(g.titleKey)}</p>
            {g.items.map((it) => (
              <a
                key={it.id}
                className="navitem"
                // A real address, so the link can be opened in a new tab; a plain click is handled below.
                href={navRoute(it.id) ?? (it.id === "assistant" ? "/ask" : "/#" + it.href)}
                aria-current={active === it.id ? "page" : undefined}
                // When the sidebar shows icons only (narrow screens), the label is visually hidden: this is the hover hint.
                title={t(it.labelKey)}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; // new tab or window: let the browser do it
                  e.preventDefault();
                  if (it.id === "assistant") onOpenAssistant();
                  else onNavigate(it.id, it.href);
                }}
              >
                <svg
                  className="navitem__icon"
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  dangerouslySetInnerHTML={{ __html: it.icon }}
                />
                <span className="navitem__label">{t(it.labelKey)}</span>
              </a>
            ))}
          </div>
        ))}
      </nav>

      <div className="user-card">
        <span className="avatar" aria-hidden="true" />
        <div className="user-card__text">
          <p className="user-card__name">{name}</p>
          {/* No placeholder text when the role is unknown. */}
          {/* The API sends the role as user_type (company_admin, branch_manager, ...): shown in words, never the code. */}
          {user.user_type && <p className="user-card__role">{t("role." + user.user_type) === "role." + user.user_type ? user.user_type : t("role." + user.user_type)}</p>}
        </div>
        <button type="button" className="user-card__out" onClick={signOut} aria-label={t("nav.signOut")} title={t("nav.signOut")}>
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M8 3.5H5A1.5 1.5 0 0 0 3.5 5v10A1.5 1.5 0 0 0 5 16.5h3M12.5 6.5 16 10l-3.5 3.5M16 10H8" />
          </svg>
        </button>
      </div>
    </aside>
  );
}
