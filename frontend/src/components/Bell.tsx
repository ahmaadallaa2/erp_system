import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { momentText } from "../lib/dates";
import { useI18n } from "../lib/i18n";
import { readNotices, useUnread, type Notice } from "../lib/notifications";
import { recordHref } from "../lib/records";
import { errorText } from "../lib/serverText";
import type { Session } from "../lib/session";
import { ICONS } from "./nav";
import "./bell.css";

/** The record a message is about, by the start of its kind, and the menu icon of that page. */
const ABOUT: [prefix: string, record: string, icon: string][] = [
  ["transfer_", "transfer", "transfers"],
  ["advance_", "advance", "advances"],
  ["payroll_", "payroll", "payroll"],
  ["owner_movement_", "owner_movement", "ownerMoves"],
  ["distribution_", "distribution", "profitSplit"],
];

/** What waits for this user, and what was decided on their requests. The panel stays open until something else is pressed. */
export function Bell({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  const unread = useUnread();
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Notice[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    readNotices().then(setRows, (e: unknown) => setError(errorText(t, e)));
    const outside = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", key);
    };
  }, [open, t]);

  const label = unread ? t("ntf.open.n", { n: unread }) : t("ntf.title");
  return (
    <div className="bell" ref={box}>
      <button ref={button} type="button" className="ask-topbar__btn bell__btn" aria-label={label} title={label} aria-expanded={open} aria-controls="bell-panel" onClick={() => setOpen((on) => !on)}>
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 8.2a5 5 0 0 1 10 0c0 4.3 1.7 5.6 1.7 5.6H3.3S5 12.5 5 8.2z" /><path d="M8.3 16.6a2 2 0 0 0 3.4 0" /></svg>
        {unread > 0 && <span className="bell__count" aria-hidden="true">{unread > 99 ? "99+" : unread}</span>}
      </button>
      {open && (
        <section className="bell__panel" id="bell-panel" aria-label={t("ntf.title")}>
          <h2 className="bell__title">{t("ntf.title")}</h2>
          {error ? (
            <p className="bell__empty" role="alert">{error}</p>
          ) : rows === null ? (
            <p className="bell__empty">{t("ui.loading")}</p>
          ) : rows.length === 0 ? (
            <p className="bell__empty">{t("ntf.none")}</p>
          ) : (
            <ul>
              {rows.map((n) => {
                const about = ABOUT.find(([prefix]) => n.kind.startsWith(prefix));
                const href = about && recordHref(session.user, about[1], n.record_id);
                const inside = (
                  <>
                    <svg className="bell__icon" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[about?.[2] ?? "dashboard"] }} />
                    <span className="bell__text">
                      <span className="bell__what">{t("ntf." + n.kind)} <bdi className="num">{n.number}</bdi></span>
                      {n.detail && <span className="bell__detail"><bdi>{n.detail}</bdi></span>}
                      <span className="bell__when">{[n.actor_name, momentText(n.created_at, lang)].filter(Boolean).join(lang === "ar" ? "، " : ", ")}</span>
                    </span>
                    {!n.is_read && <span className="bell__new"><span className="sr-only">{t("ntf.new")}</span></span>}
                  </>
                );
                return <li key={n.id}>{href ? <Link className="bell__row" to={href} onClick={() => setOpen(false)}>{inside}</Link> : <div className="bell__row">{inside}</div>}</li>;
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
