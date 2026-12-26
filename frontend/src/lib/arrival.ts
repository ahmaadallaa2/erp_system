const REDUCED = "(prefers-reduced-motion: reduce)";

/**
 * From the login page into the app: the ink of the page draws back until it is the menu (styles/arrival.css).
 * `change` saves the session and opens the page, and has to finish at once. A browser without view transitions, and a
 * user who asked for less motion, get the page directly.
 */
export function arrive(change: () => void): void {
  if (!("startViewTransition" in document) || matchMedia(REDUCED).matches) return change();
  const root = document.documentElement;
  root.classList.add("is-arriving");
  document.startViewTransition(change).finished.finally(() => root.classList.remove("is-arriving"));
}
