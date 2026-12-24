import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "./api";

export type LoadStatus = "loading" | "ready" | "error";

/** Development only: ?preview=loading | empty | error shows the loading, empty and error frames of a page. */
export function previewState(): "loading" | "empty" | "error" | null {
  if (!import.meta.env.DEV) return null;
  const p = new URLSearchParams(window.location.search).get("preview");
  return p === "loading" || p === "empty" || p === "error" ? p : null;
}

/**
 * Loads data from the API and keeps the three states a list page needs: loading, ready and error.
 * It loads when the page opens and again whenever `load` changes (wrap `load` in useCallback, with the filters it
 * depends on). `reload` runs it again, for the "Try again" button. Only the newest request may update the page.
 * `none` is the value shown by the empty preview. A preview frame replaces the first load only, so "Try again" in
 * the error preview loads for real.
 */
export function useRemote<T>(load: () => Promise<T>, none: T) {
  const preview = previewState();
  const [status, setStatus] = useState<LoadStatus>(preview === "empty" ? "ready" : preview === "error" ? "error" : "loading");
  const [data, setData] = useState<T>(none);
  // The last load was refused for lack of permission (403), which a retry cannot fix, so the page can say so.
  const [forbidden, setForbidden] = useState(false);
  const request = useRef(0);

  const run = useCallback(() => {
    const id = ++request.current;
    setStatus("loading");
    load().then(
      (next) => {
        if (id !== request.current) return;
        setData(next);
        setForbidden(false);
        setStatus("ready");
      },
      (e: unknown) => {
        if (id !== request.current) return;
        setForbidden(e instanceof ApiError && e.status === 403);
        setStatus("error");
      },
    );
  }, [load]);

  // A preview frame stands in for the first load. It stays until `load` changes or `reload` is called.
  const previewRun = useRef<(() => void) | null | undefined>(undefined);
  if (previewRun.current === undefined) previewRun.current = preview ? run : null;

  useEffect(() => {
    if (previewRun.current === run) return;
    run();
  }, [run]);

  return { status, data, forbidden, reload: run };
}
