import type { Session } from "../../lib/session";
import { InvoiceListPage } from "../invoices/InvoiceListPage";

export function SalesPage({ session }: { session: Session }) {
  return <InvoiceListPage session={session} ns="sales" />;
}
