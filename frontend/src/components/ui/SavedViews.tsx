import { useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router";
import { useI18n } from "../../lib/i18n";
import { useSession } from "../../lib/session";
import { CheckIcon } from "../../pages/invoices/components/icons";
import { TrashIcon } from "./RowActions";
import { usePopover } from "./usePopover";

interface View {
  name: string;
  search: string;
}
type Views = Record<string, View[]>;

const KEY = "wethaq.views:";

function read(user: string): Views {
  try {
    return (JSON.parse(localStorage.getItem(KEY + user) ?? "null") as Views | null) ?? {};
  } catch {
    return {};
  }
}

/** The filters in the address, without the page: a view opens on its first one. */
function filtersOf(search: string): string {
  const q = new URLSearchParams(search);
  q.delete("page");
  q.sort();
  const text = q.toString();
  return text && "?" + text;
}

/**
 * The filters and the order of a list under a name of their own. They are in the address (lib/filters.ts), so a view is
 * only that text. Kept on this device for this user. Nothing is shown while there is nothing to save or to open.
 */
export function SavedViews() {
  const { t } = useI18n();
  const user = useSession()?.user?.id ?? "";
  const { pathname, search } = useLocation();
  const { open, close, box, button, toggle } = usePopover();
  const [all, setAll] = useState(() => read(user));
  const [name, setName] = useState("");
  const mine = all[pathname] ?? [];
  const now = filtersOf(search);
  const current = mine.find((v) => v.search === now);
  if (!now && mine.length === 0) return null;

  const keep = (views: View[]) => {
    const next = { ...read(user), [pathname]: views };
    if (!views.length) delete next[pathname];
    setAll(next);
    try {
      localStorage.setItem(KEY + user, JSON.stringify(next));
    } catch {
      /* storage unavailable: it lasts until the page is left */
    }
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    const text = name.trim();
    if (!text) return;
    keep([...mine.filter((v) => v.name !== text), { name: text, search: now }]);
    setName("");
    close();
  };

  return (
    <div className="pop" ref={box}>
      <button ref={button} type="button" className="tool-btn" aria-expanded={open} onClick={toggle}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" aria-hidden="true"><path d="M4 2.8h8v10.4L8 10.4l-4 2.8z" fill={current ? "currentColor" : "none"} /></svg>
        {current ? <bdi>{current.name}</bdi> : t("views.title")}
      </button>
      {open && (
        <section className="pop__panel" aria-label={t("views.title")}>
          {mine.length > 0 && (
            <ul className="pop__list">
              {mine.map((v) => (
                <li key={v.name}>
                  <Link to={pathname + v.search} aria-current={v === current || undefined} onClick={close}><span className="pop__mark">{v === current && <CheckIcon />}</span><bdi>{v.name}</bdi></Link>
                  <button type="button" className="icon-btn icon-btn--danger" aria-label={t("views.delete", { name: v.name })} title={t("ui.delete")} onClick={() => keep(mine.filter((x) => x !== v))}><TrashIcon /></button>
                </li>
              ))}
            </ul>
          )}
          {now && !current ? (
            <form className="pop__form" onSubmit={save}>
              <label className="fld__label" htmlFor="view-name">{t("views.save")}</label>
              <input id="view-name" className="inp" maxLength={40} dir="auto" autoComplete="off" placeholder={t("views.name")} value={name} autoFocus onChange={(e) => setName(e.target.value)} />
              <button type="submit" className="btn btn--primary btn--small" aria-disabled={!name.trim() || undefined}>{t("ui.save")}</button>
            </form>
          ) : (
            <p className="pop__note">{t("views.hint")}</p>
          )}
        </section>
      )}
    </div>
  );
}
