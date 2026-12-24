import { createContext, useContext, type ReactNode } from "react";

/**
 * What differs between the Sales and the Purchases pages. Both are the same screen (Figma draws them alike), so one
 * page component serves both. This is the dictionary prefix for the words that differ, and the path in the API.
 */
export type InvoiceKind = "sales" | "purchases";

const KindContext = createContext<InvoiceKind | null>(null);

export function KindProvider({ kind, children }: { kind: InvoiceKind; children: ReactNode }) {
  return <KindContext.Provider value={kind}>{children}</KindContext.Provider>;
}

export function useKind(): InvoiceKind {
  const k = useContext(KindContext);
  if (!k) throw new Error("useKind must be used inside an invoice page");
  return k;
}
