/*
 * Sample purchase invoices (Figma: purchases_page, October 2026). The first ten rows are the ones drawn in the
 * frames; the rest are generated so the figures reconcile: 94 invoices · 4 drafts · 90 posted · posted total 867,320.50
 */
import { buildInvoices, type Invoice, type Party } from "../invoices/lib/data";

export const SUPPLIERS: readonly Party[] = [
  { id: "safa", ar: "شركة الصفا للمواد", en: "Al Safa Materials Co." },
  { id: "nokhba", ar: "مؤسسة النخبة", en: "Al Nokhba Est." },
  { id: "construction", ar: "شركة الإنشاء الحديث", en: "Modern Construction Co." },
  { id: "packaging", ar: "مصنع التعبئة المتحدة", en: "United Packaging Factory" },
  { id: "wafa", ar: "شركة الوفاء", en: "Al Wafa Co." },
  { id: "rowad", ar: "مؤسسة الرواد", en: "Al Rowad Est." },
  { id: "tamayoz", ar: "شركة التميز", en: "Al Tamayoz Co." },
  { id: "aman", ar: "مصنع الأمان", en: "Al Aman Factory" },
  { id: "shorouk", ar: "شركة الشروق", en: "Al Shorouk Co." },
  { id: "ibdaa", ar: "مؤسسة الإبداع", en: "Al Ibdaa Est." },
];

const FIGMA_ROWS: Invoice[] = [
  { no: "PUR-0128", date: "2026-10-27", party: "safa", status: "draft", cents: 5230000 },
  { no: "PUR-0127", date: "2026-10-26", party: "nokhba", status: "posted", cents: 11845075 },
  { no: "PUR-0126", date: "2026-10-25", party: "construction", status: "posted", cents: 987000 },
  { no: "PUR-0125", date: "2026-10-23", party: "packaging", status: "posted", cents: 24000000 },
  { no: "PUR-0124", date: "2026-10-22", party: "wafa", status: "draft", cents: 1560050 },
  { no: "PUR-0123", date: "2026-10-20", party: "rowad", status: "posted", cents: 7320000 },
  { no: "PUR-0122", date: "2026-10-19", party: "tamayoz", status: "posted", cents: 3141525 },
  { no: "PUR-0121", date: "2026-10-17", party: "aman", status: "posted", cents: 18765000 },
  { no: "PUR-0120", date: "2026-10-16", party: "shorouk", status: "posted", cents: 6490000 },
  { no: "PUR-0119", date: "2026-10-14", party: "ibdaa", status: "posted", cents: 2231000 },
];

export const SAMPLE_PURCHASES: Invoice[] = buildInvoices({
  prefix: "PUR-",
  figmaRows: FIGMA_ROWS,
  parties: SUPPLIERS,
  olderFrom: 118,
  olderTo: 35, // 84 older invoices, so 94 in all
  olderDrafts: new Set([97, 52]),
  postedTotalCents: 86732050, // 867,320.50
});
