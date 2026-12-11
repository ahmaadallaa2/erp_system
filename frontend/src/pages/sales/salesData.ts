/*
 * Sample sales invoices (Figma: sales_page, October 2026). The first ten rows are the ones drawn in the frames;
 * the rest are generated so the figures reconcile: 128 invoices · 6 drafts · 122 posted · posted total 1,240,500.00
 */
import { buildInvoices, type Invoice, type Party } from "../invoices/lib/data";

export const CUSTOMERS: readonly Party[] = [
  { id: "amal", ar: "شركة الأمل للتوريدات", en: "Al Amal Supplies Co." },
  { id: "riyada", ar: "مؤسسة الريادة", en: "Al Riyada Est." },
  { id: "itqan", ar: "شركة الإتقان", en: "Al Itqan Co." },
  { id: "jawda", ar: "مصنع الجودة", en: "Al Jawda Factory" },
  { id: "madar", ar: "شركة المدار", en: "Al Madar Co." },
  { id: "taqaddum", ar: "مؤسسة التقدم", en: "Al Taqaddum Est." },
  { id: "yanabee", ar: "شركة الينابيع", en: "Al Yanabee Co." },
  { id: "fajr", ar: "شركة الفجر", en: "Al Fajr Co." },
  { id: "noor", ar: "شركة النور", en: "Al Noor Co." },
  { id: "ofouq", ar: "مؤسسة الأفق", en: "Al Ofouq Est." },
];

const FIGMA_ROWS: Invoice[] = [
  { no: "INV-0128", date: "2026-10-28", party: "amal", status: "draft", cents: 1845000 },
  { no: "INV-0127", date: "2026-10-27", party: "riyada", status: "posted", cents: 9230000 },
  { no: "INV-0126", date: "2026-10-26", party: "itqan", status: "posted", cents: 784550 },
  { no: "INV-0125", date: "2026-10-24", party: "jawda", status: "posted", cents: 15600000 },
  { no: "INV-0124", date: "2026-10-23", party: "madar", status: "draft", cents: 432000 },
  { no: "INV-0123", date: "2026-10-21", party: "taqaddum", status: "posted", cents: 6177525 },
  { no: "INV-0122", date: "2026-10-20", party: "yanabee", status: "posted", cents: 2399000 },
  { no: "INV-0121", date: "2026-10-18", party: "fajr", status: "posted", cents: 31025000 },
  { no: "INV-0120", date: "2026-10-17", party: "noor", status: "posted", cents: 4560000 },
  { no: "INV-0119", date: "2026-10-15", party: "ofouq", status: "posted", cents: 1298075 },
];

export const SAMPLE_SALES: Invoice[] = buildInvoices({
  prefix: "INV-",
  figmaRows: FIGMA_ROWS,
  parties: CUSTOMERS,
  olderFrom: 118,
  olderTo: 1,
  olderDrafts: new Set([97, 61, 33, 12]),
  postedTotalCents: 124050000, // 1,240,500.00
});
