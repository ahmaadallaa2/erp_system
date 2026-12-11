/*
 * Sample data for the Accounting page (Figma accounting_page). Nothing here is wired to the backend yet; each report
 * mirrors the shape of its endpoint (apps/accounting/api/report_views.py): trial balance sections with totals,
 * income statement with net profit, balance sheet with retained earnings, and the general ledger rows.
 * All amounts are in cents so sums stay exact, and every total is computed from the rows.
 */

export interface Bilingual {
  ar: string;
  en: string;
}

export type SectionType = "assets" | "liabilities" | "equity" | "income" | "expenses";

/** Natural side of each account type: assets and expenses are debit, the rest credit. */
export const DEBIT_TYPES: ReadonlySet<SectionType> = new Set(["assets", "expenses"]);

export interface Line {
  /** Derived equity lines of the balance sheet (retained earnings, net profit) have no code. */
  code?: string;
  name: Bilingual;
  cents: number;
}

export interface Group {
  type: SectionType;
  lines: Line[];
}

export interface LedgerLine {
  day: number; // day of October 2026
  entry: string;
  ref: string;
  account: string; // account code
  partner: string; // partner id
  debitCents: number;
  creditCents: number;
  /** Running balance of the account, in cents. */
  runningCents: number;
}

export interface Reports {
  trial: Group[];
  income: { income: Line[]; expenses: Line[] };
  balance: { assets: Line[]; liabilities: Line[]; equity: Line[] };
  ledger: LedgerLine[];
}

export const PERIODS = ["2026-10", "2026-09", "2026-08"] as const;
export type Period = (typeof PERIODS)[number];
/** Only October 2026 has posted entries in the sample. */
export const DATA_PERIOD: Period = "2026-10";

interface Account {
  name: Bilingual;
  /** The ledger shows a shorter name for this account in Arabic (Figma frame D). */
  ledgerAr?: string;
}

const ACCOUNTS: Record<string, Account> = {
  "1110": { name: { ar: "الصندوق", en: "Cash" } },
  "1120": { name: { ar: "البنك", en: "Bank" } },
  "1210": { name: { ar: "العملاء", en: "Customers" } },
  "1310": { name: { ar: "المخزون", en: "Inventory" } },
  "2110": { name: { ar: "الموردون", en: "Suppliers" } },
  "2210": { name: { ar: "ضريبة القيمة المضافة المستحقة", en: "VAT payable" }, ledgerAr: "ضريبة القيمة المضافة" },
  "3100": { name: { ar: "رأس المال", en: "Share capital" } },
  "4100": { name: { ar: "إيرادات المبيعات", en: "Sales revenue" } },
  "4200": { name: { ar: "إيرادات أخرى", en: "Other income" } },
  "5100": { name: { ar: "تكلفة البضاعة المباعة", en: "Cost of goods sold" } },
  "5200": { name: { ar: "مصروفات تشغيلية", en: "Operating expenses" } },
  "5300": { name: { ar: "مصروفات تسويق", en: "Marketing expenses" } },
};

export function accountName(code: string, lang: "ar" | "en", forLedger = false): string {
  const a = ACCOUNTS[code];
  return lang === "ar" && forLedger && a.ledgerAr ? a.ledgerAr : a.name[lang];
}

const line = (code: string, cents: number): Line => ({ code, name: ACCOUNTS[code].name, cents });

export const PARTNERS: Record<string, Bilingual> = {
  "customer-a": { ar: "عميل أ", en: "Customer A" },
  "supplier-b": { ar: "مورد ب", en: "Supplier B" },
};

export function sum(lines: readonly { cents: number }[]): number {
  return lines.reduce((s, l) => s + l.cents, 0);
}

const ASSETS = [line("1110", 4500000), line("1120", 18250000), line("1210", 9630000), line("1310", 14863005)];
const LIABILITIES = [line("2110", 7120000), line("2210", 1340000)];
const EQUITY = [line("3100", 25000000)];
const TRIAL_INCOME = [line("4100", 31240000)];
const TRIAL_EXPENSES = [line("5100", 13256995), line("5200", 4200000)];

const INCOME = [line("4100", 31240000), line("4200", 485000)];
const EXPENSES = [line("5100", 13256995), line("5200", 4200000), line("5300", 980000)];

const NET_PROFIT = sum(INCOME) - sum(EXPENSES);

export const SAMPLE_REPORTS: Reports = {
  trial: [
    { type: "assets", lines: ASSETS },
    { type: "liabilities", lines: LIABILITIES },
    { type: "equity", lines: EQUITY },
    { type: "income", lines: TRIAL_INCOME },
    { type: "expenses", lines: TRIAL_EXPENSES },
  ],
  income: { income: INCOME, expenses: EXPENSES },
  balance: {
    assets: ASSETS,
    liabilities: LIABILITIES,
    equity: [
      ...EQUITY,
      { name: { ar: "أرباح مرحّلة", en: "Retained earnings" }, cents: 495000 },
      { name: { ar: "صافي ربح الفترة", en: "Net profit for the period" }, cents: NET_PROFIT },
    ],
  },
  ledger: [
    { day: 3, entry: "SAL-0042", ref: "INV-0127", account: "1210", partner: "customer-a", debitCents: 1150000, creditCents: 0, runningCents: 1150000 },
    { day: 3, entry: "SAL-0042", ref: "INV-0127", account: "4100", partner: "customer-a", debitCents: 0, creditCents: 1000000, runningCents: 1000000 },
    { day: 3, entry: "SAL-0042", ref: "INV-0127", account: "2210", partner: "customer-a", debitCents: 0, creditCents: 150000, runningCents: 150000 },
    { day: 7, entry: "PUR-0031", ref: "PUR-0127", account: "1310", partner: "supplier-b", debitCents: 1440000, creditCents: 0, runningCents: 1440000 },
    { day: 7, entry: "PUR-0031", ref: "PUR-0127", account: "2110", partner: "supplier-b", debitCents: 0, creditCents: 1440000, runningCents: 1440000 },
    { day: 12, entry: "CASH-0007", ref: "RV-0015", account: "1110", partner: "customer-a", debitCents: 1150000, creditCents: 0, runningCents: 1150000 },
    { day: 12, entry: "CASH-0007", ref: "RV-0015", account: "1210", partner: "customer-a", debitCents: 0, creditCents: 1150000, runningCents: 0 },
    { day: 19, entry: "BNK-0004", ref: "PV-0009", account: "2110", partner: "supplier-b", debitCents: 1440000, creditCents: 0, runningCents: 0 },
    { day: 19, entry: "BNK-0004", ref: "PV-0009", account: "1120", partner: "supplier-b", debitCents: 0, creditCents: 1440000, runningCents: 18250000 },
  ],
};

export const EMPTY_REPORTS: Reports = {
  trial: [],
  income: { income: [], expenses: [] },
  balance: { assets: [], liabilities: [], equity: [] },
  ledger: [],
};

/** Development only: ?preview=unbalanced shows frame H, a trial balance whose credit side is 1,250.00 short. */
function previewUnbalanced(): boolean {
  return import.meta.env.DEV && new URLSearchParams(window.location.search).get("preview") === "unbalanced";
}

const UNBALANCED: Reports = {
  ...SAMPLE_REPORTS,
  trial: SAMPLE_REPORTS.trial.map((g) =>
    g.type === "liabilities" ? { ...g, lines: g.lines.map((l) => (l.code === "2210" ? { ...l, cents: l.cents - 125000 } : l)) } : g
  ),
};

export const SAMPLE: Reports = previewUnbalanced() ? UNBALANCED : SAMPLE_REPORTS;

export function isEmptyReports(r: Reports): boolean {
  return r.trial.length === 0 && r.ledger.length === 0;
}

/** Totals of the trial balance: debit, credit, and whether they match. */
export function trialTotals(groups: Group[]) {
  let debit = 0;
  let credit = 0;
  for (const g of groups) (DEBIT_TYPES.has(g.type) ? (debit += sum(g.lines)) : (credit += sum(g.lines)));
  return { debit, credit, balanced: debit === credit };
}

export function statementTotals(r: Reports) {
  const income = sum(r.income.income);
  const expenses = sum(r.income.expenses);
  const assets = sum(r.balance.assets);
  const liabilitiesAndEquity = sum(r.balance.liabilities) + sum(r.balance.equity);
  return { income, expenses, net: income - expenses, assets, liabilitiesAndEquity, balanced: assets === liabilitiesAndEquity };
}

export function ledgerTotals(rows: LedgerLine[]) {
  return {
    debit: rows.reduce((s, r) => s + r.debitCents, 0),
    credit: rows.reduce((s, r) => s + r.creditCents, 0),
    count: rows.length,
  };
}
