import type { Session } from "../../lib/session";
import { InvoiceListPage } from "../invoices/InvoiceListPage";
import type { InvoiceKind } from "../invoices/lib/kind";
import iconPurchases from "./assets/icon-purchases.svg";
import { SAMPLE_PURCHASES, SUPPLIERS } from "./purchasesData";

const PURCHASES: InvoiceKind = { ns: "purchases", icon: iconPurchases, parties: SUPPLIERS, sample: SAMPLE_PURCHASES };

export function PurchasesPage({ session }: { session: Session }) {
  return <InvoiceListPage session={session} kind={PURCHASES} />;
}
