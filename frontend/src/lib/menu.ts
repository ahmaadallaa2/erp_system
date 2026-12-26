import { useSyncExternalStore } from "react";

/*
 * How the person left the menu: a narrow strip of icons or the whole of it, and which modules they opened. Every page
 * draws its own Sidebar, so this lives outside of them. It is kept in this browser only.
 */
interface MenuState {
  rail: boolean;
  /** The modules that show their pages: those the person opened, and the one of the open page. */
  open: string[];
}

const KEY = "wethaq.menu";

function read(): { rail: boolean; opened: string[] } {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as { rail?: unknown; opened?: unknown };
    return { rail: saved.rail === true, opened: Array.isArray(saved.opened) ? saved.opened.filter((x) => typeof x === "string") : [] };
  } catch {
    return { rail: false, opened: [] }; // storage is blocked, or the value is not ours
  }
}

/** What the person opened with their own hand. It stays open, also in the next visit. */
let { rail, opened } = read();
/** The module of the open page, opened for it. It closes again when they go to another one, so the menu does not grow. */
let here: string | undefined;
/** The module of the page that was open last. */
let last: string | undefined;
let state: MenuState = { rail, open: opened };
const listeners = new Set<() => void>();

/** tokens.css narrows --sidebar-width from this attribute, so whatever is centred beside the menu follows it. */
const mark = () => document.documentElement.toggleAttribute("data-menu-rail", state.rail);
mark();

function changed() {
  state = { rail, open: here && !opened.includes(here) ? [...opened, here] : opened };
  mark();
  try {
    localStorage.setItem(KEY, JSON.stringify({ rail, opened }));
  } catch {
    // The menu still works for this visit.
  }
  listeners.forEach((l) => l());
}

export function toggleRail() {
  rail = !rail;
  changed();
}

export function toggleModule(id: string) {
  const isOpen = state.open.includes(id);
  opened = isOpen ? opened.filter((x) => x !== id) : [...opened, id];
  if (id === here) here = undefined;
  changed();
}

/** Opens the module of a page when the person arrives in it. Closing it while they stay there is respected. */
export function enterModule(id: string | undefined) {
  if (id === last) return;
  last = here = id;
  changed();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useMenu = (): MenuState => useSyncExternalStore(subscribe, () => state);
