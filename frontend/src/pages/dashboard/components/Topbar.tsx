import { useLayoutEffect, useRef } from "react";
import { useI18n } from "../../../lib/i18n";
import { BRANCHES, MONTH_KEYS, PARTIAL_DAY, PARTIAL_MONTH, YEAR } from "../lib/data";
import { Select } from "../../../components/Select";

interface Props {
  branch: string;
  onBranch: (id: string) => void;
}

export function Topbar({ branch, onBranch }: Props) {
  const { t, lang, toggleLang } = useI18n();
  const ref = useRef<HTMLElement>(null);

  // The sticky table header sits right under the topbar, whose height changes with wrapping and language.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const sync = () => document.documentElement.style.setProperty("--topbar-offset", el.offsetHeight + "px");
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <header className="topbar" id="top" ref={ref}>
      <div className="topbar__title">
        <span className="topbar__icon" aria-hidden="true">
          <svg viewBox="0 0 20 20" fill="none">
            <rect x="3" y="3" width="6.5" height="6.5" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
            <rect x="10.5" y="3" width="6.5" height="6.5" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
            <rect x="3" y="10.5" width="6.5" height="6.5" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
            <rect x="10.5" y="10.5" width="6.5" height="6.5" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </span>
        <div>
          <h1>{t("topbar.title")}</h1>
          <p className="topbar__sub">{t("topbar.subtitle")}</p>
        </div>
        <span className="pill">{PARTIAL_DAY + " " + t(MONTH_KEYS[PARTIAL_MONTH]) + " " + YEAR}</span>
      </div>
      <div className="topbar__controls">
        <Select
          value={branch}
          options={BRANCHES.map((b) => ({ value: b.id, label: t(b.key) }))}
          onChange={onBranch}
          label={t("topbar.branch")}
          icon={
            <svg className="field__icon" width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="M4 17V5.5L10 3l6 2.5V17M2.5 17h15M8 7.5h.01M12 7.5h.01M8 10.5h.01M12 10.5h.01M8.5 17v-3h3v3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          }
        />
        <span className="pill pill--status">
          <span className="dot" aria-hidden="true" />
          <span>{t("topbar.fresh")}</span>
        </span>
        <button className="chip-btn" type="button" aria-label={(lang === "ar" ? "EN" : "AR") + ": " + t("topbar.switchLang")} onClick={toggleLang}>
          <span>{lang === "ar" ? "EN" : "AR"}</span>
        </button>
      </div>
    </header>
  );
}
