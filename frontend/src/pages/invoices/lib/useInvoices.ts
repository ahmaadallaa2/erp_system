import { useCallback, useEffect, useRef, useState } from "react";
import type { Invoice } from "./data";

/** True while the lists are the built-in sample data. The pages show a notice until the API replaces it. */
export const IS_SAMPLE_DATA = true;

export type LoadStatus = "loading" | "ready" | "error";

/** Development only: ?preview=loading | empty | error shows the loading, empty and error frames. */
function previewState(): "loading" | "empty" | "error" | null {
  if (!import.meta.env.DEV) return null;
  const p = new URLSearchParams(window.location.search).get("preview");
  return p === "loading" || p === "empty" || p === "error" ? p : null;
}

/**
 * Sample data with a load state. When the API exists, the fetch goes in `reload()` and the three states
 * (loading, ready, error) already follow from it. `none` is the value the empty preview shows.
 */
export function useSampleData<T>(sample: T, none: T) {
  const preview = previewState();
  const [status, setStatus] = useState<LoadStatus>(preview === "loading" ? "loading" : preview === "error" ? "error" : "ready");
  const [data, setData] = useState<T>(preview === "empty" ? none : sample);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const reload = useCallback(() => {
    setStatus("loading");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setData(sample);
      setStatus("ready");
    }, 500);
  }, [sample]);

  return { status, data, setData, reload };
}

/** The invoice list of the Sales and Purchases pages. */
export function useInvoices(sample: Invoice[]) {
  const { status, data, setData, reload } = useSampleData<Invoice[]>(sample, EMPTY);
  return { status, invoices: data, setInvoices: setData, reload };
}

const EMPTY: Invoice[] = [];
