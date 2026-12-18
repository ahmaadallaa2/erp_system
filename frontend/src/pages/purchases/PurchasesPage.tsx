import type { Session } from "../../lib/session";
import { InvoiceListPage } from "../invoices/InvoiceListPage";
import { loadInvoiceLines } from "../invoices/lib/lines";
import type { InvoiceKind } from "../invoices/lib/kind";
import iconPurchases from "./assets/icon-purchases.svg";
import { SAMPLE_PURCHASES, SUPPLIERS } from "./purchasesData";
import { loadPurchases, postPurchaseInvoice } from "./purchasesApi";

const PURCHASES: InvoiceKind = {
  ns: "purchases",
  icon: iconPurchases,
  parties: SUPPLIERS,
  sample: SAMPLE_PURCHASES,
  load: loadPurchases,
  post: postPurchaseInvoice,
  lines: (id, access) => loadInvoiceLines("purchases", id, access),
};

export function PurchasesPage({ session }: { session: Session }) {
  return <InvoiceListPage session={session} kind={PURCHASES} />;
}
