import { useSyncExternalStore } from "react";

/*
 * Dark (the default), light, or as the device. The colours are tokens (shared/css/tokens.css) under data-theme on <html>, which
 * index.html sets before the first paint. Kept on this device, because a phone and an office screen differ.
 */
export const THEMES = ["light", "dark", "system"] as const;
export type Theme = (typeof THEMES)[number];

const KEY = "wethaq.theme";
const DARK = matchMedia("(prefers-color-scheme: dark)");
const listeners = new Set<() => void>();

function saved(): Theme {
  try {
    return THEMES.find((x) => x === localStorage.getItem(KEY)) ?? "dark";
  } catch {
    return "dark";
  }
}

let theme = saved();

const isDark = () => theme === "dark" || (theme === "system" && DARK.matches);

function apply() {
  if (isDark()) document.documentElement.dataset.theme = "dark";
  else delete document.documentElement.dataset.theme;
  listeners.forEach((l) => l());
}

DARK.addEventListener("change", () => theme === "system" && apply());
window.addEventListener("storage", (e) => {
  if (e.key !== KEY) return;
  theme = saved(); // changed in another tab
  apply();
});

export function setTheme(next: Theme): void {
  theme = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* storage unavailable: it lasts until the page is left */
  }
  if ("startViewTransition" in document && !matchMedia("(prefers-reduced-motion: reduce)").matches) document.startViewTransition(apply);
  else apply();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** The choice, and what it means now. */
export function useTheme(): { theme: Theme; dark: boolean } {
  const chosen = useSyncExternalStore(subscribe, () => theme);
  const dark = useSyncExternalStore(subscribe, isDark);
  return { theme: chosen, dark };
}
