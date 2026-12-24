/**
 * A persistent live region for the list result ("Showing 1–10 of 128" or "No matching invoices").
 * It stays mounted while the list, the pager and the no-results card come and go, so screen readers hear every change.
 */
export function ResultStatus({ text }: { text: string }) {
  return <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">{text}</p>;
}
