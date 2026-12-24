import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { scopeKey } from "../lib/access";
import { useI18n } from "../lib/i18n";
import type { Session } from "../lib/session";
import type { Lang } from "../lib/types";
import iconCheck from "./assets/icon-check.svg";
import iconChevDown from "./assets/icon-chevdown.svg";
import "./page-topbar.css";

const LANGS: Lang[] = ["ar", "en"];

/** Language menu (frame H): the button shows the current language; the list marks it with a check. */
function LanguageMenu() {
  const { t, lang, toggleLang } = useI18n();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const focusOnOpen = useRef(false);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  useEffect(() => {
    if (open && focusOnOpen.current) {
      focusOnOpen.current = false;
      listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
    }
  }, [open]);

  const choose = (l: Lang) => {
    if (l !== lang) toggleLang();
    setOpen(false);
    btnRef.current?.focus();
  };

  const onListKey = (e: KeyboardEvent<HTMLUListElement>) => {
    const items = Array.from(listRef.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? []);
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      btnRef.current?.focus();
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  };

  return (
    <div
      className="lang-menu"
      ref={wrapRef}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.preventDefault();
          setOpen(false);
          btnRef.current?.focus();
        }
      }}
      onBlur={(e) => {
        // Close when focus leaves the button and the list.
        if (open && !wrapRef.current?.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        ref={btnRef}
        type="button"
        className="ask-topbar__btn ask-topbar__btn--lang"
        aria-label={t("topbar.switchLang")}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={(e) => {
          // Enter or Space (detail 0) opens the list with focus on the current language.
          if (e.detail === 0 && !open) focusOnOpen.current = true;
          setOpen((o) => !o);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            focusOnOpen.current = true;
            setOpen(true);
          }
        }}
      >
        <span>{lang.toUpperCase()}</span>
        <img src={iconChevDown} width={16} height={16} alt="" />
      </button>
      {open && (
        <ul ref={listRef} className="lang-menu__panel" role="listbox" aria-label={t("topbar.switchLang")} onKeyDown={onListKey}>
          {LANGS.map((l) => (
            <li
              key={l}
              role="option"
              tabIndex={-1}
              aria-selected={lang === l}
              className="lang-menu__opt"
              onClick={() => choose(l)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  choose(l);
                }
              }}
            >
              <span className="lang-menu__name" lang={l}>{t(`askpage.lang.${l}`)}</span>
              <span className="lang-menu__end">
                {lang === l && <img className="lang-menu__check" src={iconCheck} width={16} height={16} alt="" />}
                <span className="lang-menu__code">{l.toUpperCase()}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Top bar (Figma "Shell/TopBar"): title at the start, branch and language at the end. The Figma avatar is left out:
 * the signed-in user is already in the sidebar's user card, and a picture that opens nothing reads as a button.
 */
export function PageTopbar({ title, icon, session }: { title: string; icon: ReactNode; session: Session }) {
  const { t } = useI18n();
  return (
    <header className="ask-topbar">
      <div className="ask-topbar__title">
        <span className="ask-topbar__tile">
          {typeof icon === "string" ? <img src={icon} width={20} height={20} alt="" /> : icon}
        </span>
        <h1>{title}</h1>
      </div>
      <div className="ask-topbar__controls">
        {/* The scope comes from the signed-in user (JWT): the whole company, or the user's own branch.
            It is a label, not a control, until switching scope exists, so it has no menu arrow. */}
        <div className="ask-topbar__btn ask-topbar__scope">
          <span>{t("topbar.branch")} {t(scopeKey(session))}</span>
        </div>
        <LanguageMenu />
      </div>
    </header>
  );
}
