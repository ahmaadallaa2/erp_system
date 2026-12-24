import type { Session } from "../../lib/session";
import iconSales from "../ask-wethaq/assets/icon-sales.svg";
import { InvoiceListPage } from "../invoices/InvoiceListPage";

export function SalesPage({ session }: { session: Session }) {
  return <InvoiceListPage session={session} ns="sales" icon={iconSales} />;
}
