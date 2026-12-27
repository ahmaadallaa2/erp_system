import { useI18n } from "../lib/i18n";
import { setTheme, useTheme } from "../lib/theme";

/** Light or dark, in the top bar. "As the device" is on the profile page. */
export function ThemeButton() {
  const { t } = useI18n();
  const { dark } = useTheme();
  const label = t(dark ? "theme.toLight" : "theme.toDark");
  return (
    <button type="button" className="ask-topbar__btn theme-btn" aria-label={label} title={label} onClick={() => setTheme(dark ? "light" : "dark")}>
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {dark ? <><circle cx="10" cy="10" r="3.4" /><path d="M10 2.6v1.6M10 15.8v1.6M2.6 10h1.6M15.8 10h1.6M4.8 4.8l1.1 1.1M14.1 14.1l1.1 1.1M4.8 15.2l1.1-1.1M14.1 5.9l1.1-1.1" /></> : <path d="M16.6 11.9A7 7 0 0 1 8.1 3.4a7 7 0 1 0 8.5 8.5z" />}
      </svg>
    </button>
  );
}
