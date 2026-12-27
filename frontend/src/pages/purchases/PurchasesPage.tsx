import type { Session } from "../../lib/session";
import { InvoiceListPage } from "../invoices/InvoiceListPage";

export function PurchasesPage({ session }: { session: Session }) {
  return <InvoiceListPage session={session} ns="purchases" />;
}
