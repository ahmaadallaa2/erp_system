import { useCallback, useMemo, useState } from "react";
import { foldSearch } from "./format";
import { PAGE_SIZE, apiPage, everyPage, useSettled, type ApiPage } from "./paged";
import { useRemote } from "./useRemote";

/** The search and the page of a list. A new search starts at the first page, and so does one that comes with a link (`start`). */
export function useListState(start = "") {
  const [query, setQueryText] = useState(start);
  const [page, setPage] = useState(1);
  const [from, setFrom] = useState(start);
  if (from !== start) {
    setFrom(start);
    setQueryText(start);
    setPage(1);
  }
  const setQuery = useCallback((q: string) => {
    setQueryText(q);
    setPage(1);
  }, []);
  return { query, setQuery, page, setPage };
}

/** A list the server searches and cuts into pages. `params` are its filters (memoize them). */
export function usePagedList<T>(path: string, params: Record<string, string | undefined>, state: ReturnType<typeof useListState>) {
  const search = useSettled(state.query);
  const load = useCallback(() => apiPage<T>(path, "", { ...params, search: search.trim() }, state.page), [path, params, search, state.page]);
  const { data, ...remote } = useRemote<ApiPage<T>>(load, { count: 0, results: [] }, true);
  /** Every row the filters leave, on all pages: for a file. */
  const every = useCallback(() => everyPage<T>(path, { ...params, search: search.trim() }), [path, params, search]);
  return { ...remote, rows: data.results, total: data.count, every };
}

/** A short list read whole: searched and cut into pages here. */
export function useWholeList<T>(load: () => Promise<T[]>, textOf: (row: T) => string, keep: (row: T) => boolean, state: ReturnType<typeof useListState>) {
  const { data, ...remote } = useRemote<T[]>(load, [], true);
  const q = foldSearch(state.query);
  const found = useMemo(() => data.filter((row) => keep(row) && (!q || foldSearch(textOf(row)).includes(q))), [data, q, keep, textOf]);
  // The last row of the last page may have been deleted.
  const page = Math.min(state.page, Math.max(1, Math.ceil(found.length / PAGE_SIZE)));
  const every = useCallback(() => Promise.resolve(found), [found]);
  return { ...remote, every, all: data, rows: found.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), total: found.length };
}
