import { useCallback, useEffect, useRef, useState } from "react";
import type { Invoice, Party } from "./data";
import { previewState, type LoadStatus } from "../../../lib/useRemote";

/** The list and the people on it, as one value so both load and fail together. */
export interface InvoiceData {
  invoices: Invoice[];
  parties: readonly Party[];
}

/** Where a page's list comes from: its sample data, and the API once it is connected (`load`). */
export interface InvoiceSource {
  sample: Invoice[];
  parties: readonly Party[];
  /** Loads the list from the API. Without it the page keeps its sample data. */
  load?: (access: string) => Promise<InvoiceData>;
}

/**
 * The list of the Sales and Purchases pages, with a load state. With `load`, the list comes from the API and the
 * three states (loading, ready, error) follow from the request. Without it, the sample data appears after a short
 * delay, as the pages did before they were connected.
 */
export function useInvoices(source: InvoiceSource, access: string) {
  const { sample, parties, load } = source;
  const preview = previewState();
  const live = load !== undefined && preview === null;
  const [status, setStatus] = useState<LoadStatus>(
    preview === "loading" || live ? "loading" : preview === "error" ? "error" : "ready",
  );
  const [data, setData] = useState<InvoiceData>(() =>
    preview === "empty" ? { invoices: [], parties } : { invoices: sample, parties },
  );
  const timer = useRef<number | undefined>(undefined);
  const request = useRef(0);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const reload = useCallback(() => {
    window.clearTimeout(timer.current);
    setStatus("loading");
    if (load) {
      // Only the newest request may update the page, so a slow reply cannot overwrite a newer one.
      const id = ++request.current;
      load(access).then(
        (next) => {
          if (id !== request.current) return;
          setData(next);
          setStatus("ready");
        },
        () => {
          if (id === request.current) setStatus("error");
        },
      );
      return;
    }
    timer.current = window.setTimeout(() => {
      setData({ invoices: sample, parties });
      setStatus("ready");
    }, 500);
  }, [load, access, sample, parties]);

  useEffect(() => {
    if (live) reload();
  }, [live, reload]);

  const setInvoices = useCallback((change: (list: Invoice[]) => Invoice[]) => {
    setData((d) => ({ ...d, invoices: change(d.invoices) }));
  }, []);

  return { status, invoices: data.invoices, parties: data.parties, setInvoices, reload };
}
