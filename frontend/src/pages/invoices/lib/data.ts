export type InvoiceStatus = "draft" | "posted" | "cancelled";

export interface Invoice {
  /** Identifies the row. Invoice numbers repeat across branches (each branch numbers from 1). */
  id: string;
  no: string;
  /** Invoice date as YYYY-MM-DD, as the API sends it. */
  date: string;
  /** Name of the customer (sales) or supplier (purchases). The API has one name, used in both languages. */
  partyName: string;
  /** Sales only. */
  rep: string;
  status: InvoiceStatus;
  /** Amounts as the API writes them. */
  total: string;
  net: string;
  vat: string;
  paid: string;
  left: string;
  due: string | null;
  branch: string;
  warehouse: string;
  notes: string;
}

/** A customer or a supplier. */
export interface Party {
  id: string;
  name: string;
}

const DATE_EN = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });
const DATE_AR = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { day: "numeric", month: "long", year: "numeric" });

/** An API date (YYYY-MM-DD) as "28 أكتوبر 2026" / "Oct 28, 2026". */
export function isoDateText(iso: string, lang: "ar" | "en"): string {
  const [y, m, d] = iso.split("-").map(Number);
  return (lang === "ar" ? DATE_AR : DATE_EN).format(new Date(y, m - 1, d));
}
