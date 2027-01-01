import { useCallback, useMemo, useRef } from "react";
import { useSearchParams } from "react-router";
import type { SortState } from "../components/SortHeader";

/*
 * The filters of a list live in the address: a reload, Back from a document, a link to a colleague and a saved view
 * (components/ui/SavedViews.tsx) all show the same rows. A filter at its usual value is not written.
 */

/** Changes made in one event are written together: the router would keep only the last of them. */
let pending: URLSearchParams | null = null;

/** Writes parameters of the address; null takes one out. Any change but one of the page starts at the first page. */
function useWrite() {
  const [, setUrl] = useSearchParams();
  const latest = useRef(setUrl);
  latest.current = setUrl;
  return useCallback((changes: Record<string, string | null>) => {
    const path = window.location.pathname;
    const first = pending === null;
    pending ??= new URLSearchParams(window.location.search);
    if (!("page" in changes)) pending.delete("page");
    // Another tab has other columns, so the order of this one means nothing there.
    if ("tab" in changes || "view" in changes) pending.delete("sort");
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) pending.delete(key);
      else pending.set(key, value);
    }
    if (!first) return;
    queueMicrotask(() => {
      const next = pending!;
      pending = null;
      if (window.location.pathname === path && next.toString() !== new URLSearchParams(window.location.search).toString()) latest.current(next, { replace: true });
    });
  }, []);
}

/** One filter. `usual` is its value when the address does not name it; with `allowed`, any other text counts as that too. */
export function useFilter<V extends string = string>(key: string, usual: NoInfer<V> = "" as V, allowed?: readonly NoInfer<V>[]): [V, (value: V) => void] {
  const [url] = useSearchParams();
  const write = useWrite();
  const text = url.get(key) as V | null;
  const value = text === null || (allowed && text !== usual && !allowed.includes(text as NoInfer<V>)) ? usual : text;
  return [value, useCallback((next: V) => write({ [key]: next === usual ? null : next }), [write, key, usual])];
}

/** From and to, both optional. */
export function useRange(): [{ from: string; to: string }, (range: { from: string; to: string }) => void] {
  const [url] = useSearchParams();
  const write = useWrite();
  const [from, to] = [url.get("from") ?? "", url.get("to") ?? ""];
  return [useMemo(() => ({ from, to }), [from, to]), useCallback((r) => write({ from: r.from || null, to: r.to || null }), [write])];
}

/** The order of a list, "-date" in the address. */
export function useSort<K extends string = string>(key: NoInfer<K>, dir: "asc" | "desc" = "asc"): [SortState<K>, (change: (now: SortState<K>) => SortState<K>) => void] {
  const usual = (dir === "desc" ? "-" : "") + key;
  const [text, setText] = useFilter("sort", usual);
  const sort = useMemo(() => ({ key: text.replace(/^-/, "") as K, dir: text.startsWith("-") ? ("desc" as const) : ("asc" as const) }), [text]);
  return [
    sort,
    (change) => {
      const next = change(sort);
      setText((next.dir === "desc" ? "-" : "") + next.key);
    },
  ];
}

/** The page of a list, from 1. */
export function usePageNumber(): [number, (page: number) => void] {
  const [url] = useSearchParams();
  const write = useWrite();
  return [Math.max(1, Math.trunc(Number(url.get("page"))) || 1), useCallback((page: number) => write({ page: page > 1 ? String(page) : null }), [write])];
}

const LAST = "wethaq.list:";

/** Remembers how a list was left, for the way back from one of its documents. */
export function rememberList(path: string, search: string): void {
  try {
    sessionStorage.setItem(LAST + path, search);
  } catch {
    /* storage unavailable */
  }
}

/** The address of a list as it was left in this tab, when it is the same list: its own parameters are all still there. */
export function listAsLeft(to: string): string {
  const [path, query = ""] = to.split("?");
  try {
    const search = sessionStorage.getItem(LAST + path) ?? "";
    const left = new URLSearchParams(search);
    return search && [...new URLSearchParams(query)].every(([k, v]) => left.get(k) === v) ? path + search : to;
  } catch {
    return to;
  }
}
