import { createContext, useContext, type ReactNode } from "react";
import type { Invoice, Party } from "./data";
import type { InvoiceData } from "./useInvoices";
import type { InvoiceLine } from "./lines";

/**
 * What differs between the Sales and the Purchases pages. Both are the same screen (Figma draws them alike), so
 * one page component serves both and reads this: the dictionary prefix for the words that differ ("sales" or
 * "purchases"), the sidebar item, the icon, the people on the invoices and the sample list.
 */
export interface InvoiceKind {
  ns: "sales" | "purchases";
  icon: string;
  /** Customers (sales) or suppliers (purchases). */
  parties: readonly Party[];
  sample: Invoice[];
  /** Loads the list from the API. Pages that are not connected yet leave it out and keep the sample data. */
  load?: (access: string) => Promise<InvoiceData>;
  /** Posts a draft on the server and returns the fields the server decided. Without it, posting only changes the sample row. */
  post?: (id: string, access: string) => Promise<Partial<Invoice>>;
  /** Loads a draft's lines for the post dialog. Without it (sample rows) the dialog shows the summary only. */
  lines?: (id: string, access: string) => Promise<InvoiceLine[]>;
}

const KindContext = createContext<InvoiceKind | null>(null);

export function KindProvider({ kind, children }: { kind: InvoiceKind; children: ReactNode }) {
  return <KindContext.Provider value={kind}>{children}</KindContext.Provider>;
}

export function useKind(): InvoiceKind {
  const k = useContext(KindContext);
  if (!k) throw new Error("useKind must be used inside an invoice page");
  return k;
}
