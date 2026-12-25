import { useSyncExternalStore } from "react";

/*
 * How the person left the menu: a narrow strip of icons or the whole of it, and which modules are open. Every page draws
 * its own Sidebar, so this lives outside of them. It is kept in this browser only.
 */
interface MenuState {
  rail: boolean;
  open: string[];
}

const KEY = "wethaq.menu";

function read(): MenuState {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<MenuState>;
    return { rail: saved.rail === true, open: Array.isArray(saved.open) ? saved.open.filter((x) => typeof x === "string") : [] };
  } catch {
    return { rail: false, open: [] }; // storage is blocked, or the value is not ours
  }
}

let state = read();
/** The module of the page that was open last. */
let last: string | undefined;
const listeners = new Set<() => void>();

/** tokens.css narrows --sidebar-width from this attribute, so whatever is centred beside the menu follows it. */
const mark = () => document.documentElement.toggleAttribute("data-menu-rail", state.rail);
mark();

function set(next: MenuState) {
  state = next;
  mark();
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // The menu still works for this visit.
  }
  listeners.forEach((l) => l());
}

export const toggleRail = () => set({ ...state, rail: !state.rail });

export const toggleModule = (id: string) => set({ ...state, open: state.open.includes(id) ? state.open.filter((x) => x !== id) : [...state.open, id] });

/** Opens the module of a page when the person arrives in it. Closing it while they stay there is respected. */
export function enterModule(id: string | undefined) {
  if (id === last) return;
  last = id;
  if (id && !state.open.includes(id)) set({ ...state, open: [...state.open, id] });
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useMenu = (): MenuState => useSyncExternalStore(subscribe, () => state);
