import type { Session } from "../../lib/session";
import { InvoiceListPage } from "../invoices/InvoiceListPage";
import iconPurchases from "./assets/icon-purchases.svg";

export function PurchasesPage({ session }: { session: Session }) {
  return <InvoiceListPage session={session} ns="purchases" icon={iconPurchases} />;
}
