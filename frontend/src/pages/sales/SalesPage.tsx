import type { Session } from "../../lib/session";
import iconSales from "../ask-wethaq/assets/icon-sales.svg";
import { InvoiceListPage } from "../invoices/InvoiceListPage";
import type { InvoiceKind } from "../invoices/lib/kind";
import { CUSTOMERS, SAMPLE_SALES } from "./salesData";
import { loadSales, postSalesInvoice } from "./salesApi";
import { loadInvoiceLines } from "../invoices/lib/lines";

const SALES: InvoiceKind = {
  ns: "sales",
  icon: iconSales,
  parties: CUSTOMERS,
  sample: SAMPLE_SALES,
  load: loadSales,
  post: postSalesInvoice,
  lines: (id, access) => loadInvoiceLines("sales", id, access),
};

export function SalesPage({ session }: { session: Session }) {
  return <InvoiceListPage session={session} kind={SALES} />;
}
