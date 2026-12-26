import { useCallback, useRef } from "react";
import { useRemote } from "../../../lib/useRemote";
import { loadInvoiceList, loadInvoiceOverview, type InvoiceList, type InvoiceOverview, type InvoiceQuery } from "./invoicesApi";
import type { InvoiceKind } from "./kind";

const NONE: InvoiceOverview & InvoiceList = {
  parties: [],
  drafts: 0,
  draftTotal: 0,
  posted: 0,
  postedTotal: 0,
  cancelled: 0,
  oldestDraft: null,
  rows: [],
  total: 0,
  counts: { draft: 0, posted: 0, cancelled: 0, overdue: 0 },
};

/**
 * One page of the Sales or Purchases list, with the figures of the whole list. A new query (memoize it) reads the page
 * again and keeps the old rows on screen until it arrives; the figures are read once, and again by `reload`.
 */
export function useInvoices(kind: InvoiceKind, access: string, query: InvoiceQuery) {
  const overview = useRef<Promise<InvoiceOverview> | null>(null);

  const load = useCallback(async () => {
    overview.current ??= loadInvoiceOverview(kind, access);
    try {
      const [figures, list] = await Promise.all([overview.current, loadInvoiceList(kind, access, query)]);
      return { ...figures, ...list };
    } catch (e) {
      overview.current = null;
      throw e;
    }
  }, [kind, access, query]);

  const remote = useRemote(load, NONE, true);
  const run = remote.reload;
  const reload = useCallback(() => {
    overview.current = null;
    return run();
  }, [run]);

  return { ...remote, reload };
}
