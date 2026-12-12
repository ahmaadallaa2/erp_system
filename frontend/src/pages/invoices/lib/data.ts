/*
 * Shared invoice types and the sample-data builder used by the Sales and Purchases pages.
 * Nothing here is wired to the backend yet: each page supplies its own sample list (see sales/salesData.ts and
 * purchases/purchasesData.ts) and replaces it with the real endpoint when the page is connected.
 */

export type InvoiceStatus = "draft" | "posted";

export interface Invoice {
  /** Id in the API. Sample rows have none, so posting them stays local. */
  id?: string;
  no: string; // "INV-0128" / "PUR-0128"
  /** Invoice date as YYYY-MM-DD, as the API sends it. */
  date: string;
  /** Id of the customer (sales) or supplier (purchases), see `Party`. */
  party: string;
  status: InvoiceStatus;
  /** Total in cents, so sums stay exact. */
  cents: number;
}

/**
 * What identifies a row. Invoice numbers repeat across branches (each branch numbers from 1), so a connected row
 * is identified by its API id; the number is only for display. Sample rows have no id and use their number.
 */
export function rowKey(r: Invoice): string {
  return r.id ?? r.no;
}

/** A customer or a supplier. */
export interface Party {
  id: string;
  ar: string;
  en: string;
}

interface SampleSpec {
  prefix: string; // "INV-"
  /** The rows drawn in the Figma frames (newest first). */
  figmaRows: Invoice[];
  parties: readonly Party[];
  /** Older invoices are numbered from `olderFrom` down to `olderTo`. */
  olderFrom: number;
  olderTo: number;
  olderDrafts: ReadonlySet<number>;
  /** Total of the posted invoices, in cents. The generated rows are scaled so the figure in the frames reconciles. */
  postedTotalCents: number;
}

/** A sample date in October 2026, as YYYY-MM-DD. */
export function octoberDate(day: number): string {
  return "2026-10-" + String(day).padStart(2, "0");
}

/** The Figma rows plus deterministic older ones; the posted total matches `postedTotalCents` exactly. */
export function buildInvoices(spec: SampleSpec): Invoice[] {
  const { prefix, figmaRows, parties, olderFrom, olderTo, olderDrafts, postedTotalCents } = spec;

  const older: Invoice[] = [];
  for (let n = olderFrom; n >= olderTo; n--) {
    older.push({
      no: prefix + String(n).padStart(4, "0"),
      date: octoberDate(Math.max(1, Math.ceil((n * 14) / olderFrom))),
      party: parties[(n * 7) % parties.length].id,
      status: olderDrafts.has(n) ? "draft" : "posted",
      cents: ((n * 7919) % 8000 + 500) * 100 + ((n * 37) % 100),
    });
  }

  const postedFigma = figmaRows.filter((r) => r.status === "posted").reduce((s, r) => s + r.cents, 0);
  const target = postedTotalCents - postedFigma;
  const posted = older.filter((r) => r.status === "posted");
  const raw = posted.reduce((s, r) => s + r.cents, 0);
  posted.forEach((r) => {
    r.cents = Math.round((r.cents * target) / raw);
  });
  posted[0].cents += target - posted.reduce((s, r) => s + r.cents, 0);

  return [...figmaRows, ...older];
}

const DATE_EN = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });
const DATE_AR = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { day: "numeric", month: "long", year: "numeric" });

/** "28 أكتوبر 2026" / "Oct 28, 2026". */
export function dateText(day: number, lang: "ar" | "en"): string {
  const d = new Date(2026, 9, day);
  return (lang === "ar" ? DATE_AR : DATE_EN).format(d);
}

/** An invoice date (YYYY-MM-DD) in the same format as `dateText`. */
export function isoDateText(iso: string, lang: "ar" | "en"): string {
  const [y, m, d] = iso.split("-").map(Number);
  return (lang === "ar" ? DATE_AR : DATE_EN).format(new Date(y, m - 1, d));
}
