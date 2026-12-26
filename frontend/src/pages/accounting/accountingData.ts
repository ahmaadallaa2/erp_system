import { serverDay } from "../dashboard/viewsApi";
/*
 * Models of the Accounting reports and the sample used by the design previews (Figma accounting_page). The page loads
 * its reports from the API (see accountingApi.ts); each report mirrors the shape of its endpoint
 * (apps/accounting/api/report_views.py): trial balance sections, income statement with net profit, balance sheet with
 * retained earnings, and the general ledger rows. All amounts are in cents so sums stay exact, and every total is
 * computed from the rows.
 */

export interface Bilingual {
  ar: string;
  en: string;
}

export type SectionType = "assets" | "liabilities" | "equity" | "income" | "expenses";

/** Natural side of each account type: assets and expenses are debit, the rest credit. */
const DEBIT_TYPES: ReadonlySet<SectionType> = new Set(["assets", "expenses"]);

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
  /** Entry date as YYYY-MM-DD. */
  date: string;
  entry: string;
  ref: string;
  account: string; // account code
  accountName: Bilingual;
  /** The partner on the line, or null when there is none. */
  partner: Bilingual | null;
  debitCents: number;
  creditCents: number;
  /** Running balance of the account, in cents. */
  runningCents: number;
}

/** A trial balance line: the account's debit and credit totals, each side on its own, as the API gives them. */
export interface TrialLine {
  code: string;
  name: Bilingual;
  debitCents: number;
  creditCents: number;
}

export interface TrialGroup {
  type: SectionType;
  lines: TrialLine[];
}

export interface Reports {
  trial: TrialGroup[];
  income: { income: Line[]; expenses: Line[] };
  balance: { assets: Line[]; liabilities: Line[]; equity: Line[] };
  ledger: LedgerLine[];
  /**
   * Each account's balance on the day before the period starts, in cents, signed by its natural side (as the ledger's
   * running balance is). The ledger endpoint starts every running balance at zero on the first day of the period,
   * so the page adds this to it. An account missing here had no entries before the period.
   */
  opening: Record<string, number>;
}

/**
 * A reporting period, as a key: "2026-12" (a month), "2026-Q4" (a quarter), "2026-YTD" (the year to date) or
 * "2025-Y" (a whole year). Years are calendar years: the API has no fiscal-year endpoint yet.
 */
export type Period = string;

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** The day of the server. On a frozen dataset the reports then open in a month that has entries. */
export function serverDate(): Date {
  const [y, m, d] = serverDay().split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** The month of a date, as YYYY-MM. */
export function periodOf(d: Date): Period {
  return d.getFullYear() + "-" + pad(d.getMonth() + 1);
}

/**
 * The periods the menu offers, most used first: the year to date, the current quarter and the three before it,
 * last year, then the current month and the 11 before it.
 */
export function periodOptions(now = serverDate()): Period[] {
  const y = now.getFullYear();
  const q = Math.floor(now.getMonth() / 3); // 0..3
  const quarters = Array.from({ length: 4 }, (_, i) => {
    const n = q - i;
    return n >= 0 ? `${y}-Q${n + 1}` : `${y - 1}-Q${n + 5}`;
  });
  const months = Array.from({ length: 12 }, (_, i) => periodOf(new Date(y, now.getMonth() - i, 1)));
  return [`${y}-YTD`, ...quarters, `${y - 1}-Y`, ...months];
}

/** First and last day of a period, as YYYY-MM-DD (the filters of the report endpoints). The year to date ends today. */
export function periodRange(p: Period, now = serverDate()): { start: string; end: string } {
  const [ys, rest] = p.split("-");
  const y = Number(ys);
  if (rest === "YTD") return { start: `${y}-01-01`, end: iso(now) };
  if (rest === "Y") return { start: `${y}-01-01`, end: `${y}-12-31` };
  if (rest.startsWith("Q")) {
    const first = (Number(rest.slice(1)) - 1) * 3; // month index 0, 3, 6, 9
    return { start: `${y}-${pad(first + 1)}-01`, end: iso(new Date(y, first + 3, 0)) };
  }
  const m = Number(rest);
  return { start: `${y}-${pad(m)}-01`, end: iso(new Date(y, m, 0)) };
}

/** The day before a YYYY-MM-DD date: the end of the opening balance. */
export function dayBefore(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return iso(new Date(y, m - 1, d - 1));
}

const MONTH = { ar: new Intl.DateTimeFormat("ar-EG-u-nu-latn", { month: "long", year: "numeric" }), en: new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }) };
const DAY = { ar: new Intl.DateTimeFormat("ar-EG-u-nu-latn", { day: "numeric", month: "long", year: "numeric" }), en: new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }) };
const QUARTER_AR = ["الربع الأول", "الربع الثاني", "الربع الثالث", "الربع الرابع"];

/** "October 2026", "Q4 2026", "2026 to date", "Year 2025" (and the Arabic). */
export function periodLabel(p: Period, lang: "ar" | "en"): string {
  const [ys, rest] = p.split("-");
  if (rest === "YTD") return lang === "ar" ? `من بداية ${ys} حتى اليوم` : `${ys} to date`;
  if (rest === "Y") return lang === "ar" ? `سنة ${ys} كاملة` : `Full year ${ys}`;
  if (rest.startsWith("Q")) {
    const n = Number(rest.slice(1));
    return lang === "ar" ? `${QUARTER_AR[n - 1]} ${ys}` : `Q${n} ${ys}`;
  }
  return MONTH[lang].format(new Date(Number(ys), Number(rest) - 1, 1));
}

/** The period's last day, for the balance sheet ("31 Oct 2026"); the year to date ends today. */
export function periodEndLabel(p: Period, lang: "ar" | "en"): string {
  const [y, m, d] = periodRange(p).end.split("-").map(Number);
  return DAY[lang].format(new Date(y, m - 1, d));
}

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

/** The name the ledger shows for a sample account (Arabic may be shorter, Figma frame D). */
function ledgerName(code: string): Bilingual {
  const a = ACCOUNTS[code];
  return { ar: a.ledgerAr ?? a.name.ar, en: a.name.en };
}

const line = (code: string, cents: number): Line => ({ code, name: ACCOUNTS[code].name, cents });

const PARTNERS: Record<string, Bilingual> = {
  "customer-a": { ar: "عميل أ", en: "Customer A" },
  "supplier-b": { ar: "مورد ب", en: "Supplier B" },
};

/** Filter key of a ledger line's partner: stable across languages, empty when the line has none. */
export function partnerKey(r: { partner: Bilingual | null }): string {
  return r.partner?.en ?? "";
}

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

const ledgerRow = (day: number, entry: string, ref: string, account: string, partner: string, debitCents: number, creditCents: number, runningCents: number): LedgerLine => ({
  date: "2026-10-" + String(day).padStart(2, "0"),
  entry,
  ref,
  account,
  accountName: ledgerName(account),
  partner: PARTNERS[partner],
  debitCents,
  creditCents,
  runningCents,
});

/** Sample trial balance as net balances per account type (the shape the statements use). */
const TRIAL_NET: Group[] = [
  { type: "assets", lines: ASSETS },
  { type: "liabilities", lines: LIABILITIES },
  { type: "equity", lines: EQUITY },
  { type: "income", lines: TRIAL_INCOME },
  { type: "expenses", lines: TRIAL_EXPENSES },
];

/** Splits a net balance into the side it sits on: a balance on its natural side is a debit (assets, expenses) or a credit. */
function toTrial(groups: Group[]): TrialGroup[] {
  return groups.map((g) => ({
    type: g.type,
    lines: g.lines.map((l) => {
      const onDebit = DEBIT_TYPES.has(g.type) ? l.cents >= 0 : l.cents < 0;
      const amount = Math.abs(l.cents);
      return { code: l.code ?? "", name: l.name, debitCents: onDebit ? amount : 0, creditCents: onDebit ? 0 : amount };
    }),
  }));
}

const SAMPLE_REPORTS: Reports = {
  opening: {},
  trial: toTrial(TRIAL_NET),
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
    ledgerRow(3, "SAL-0042", "INV-0127", "1210", "customer-a", 1150000, 0, 1150000),
    ledgerRow(3, "SAL-0042", "INV-0127", "4100", "customer-a", 0, 1000000, 1000000),
    ledgerRow(3, "SAL-0042", "INV-0127", "2210", "customer-a", 0, 150000, 150000),
    ledgerRow(7, "PUR-0031", "PUR-0127", "1310", "supplier-b", 1440000, 0, 1440000),
    ledgerRow(7, "PUR-0031", "PUR-0127", "2110", "supplier-b", 0, 1440000, 1440000),
    ledgerRow(12, "CASH-0007", "RV-0015", "1110", "customer-a", 1150000, 0, 1150000),
    ledgerRow(12, "CASH-0007", "RV-0015", "1210", "customer-a", 0, 1150000, 0),
    ledgerRow(19, "BNK-0004", "PV-0009", "2110", "supplier-b", 1440000, 0, 0),
    ledgerRow(19, "BNK-0004", "PV-0009", "1120", "supplier-b", 0, 1440000, 18250000),
  ],
};

export const EMPTY_REPORTS: Reports = {
  opening: {},
  trial: [],
  income: { income: [], expenses: [] },
  balance: { assets: [], liabilities: [], equity: [] },
  ledger: [],
};

/** Development only: ?preview=unbalanced shows frame H, a trial balance whose credit side is 1,250.00 short. */
export function previewUnbalanced(): boolean {
  return import.meta.env.DEV && new URLSearchParams(window.location.search).get("preview") === "unbalanced";
}

export const UNBALANCED: Reports = {
  ...SAMPLE_REPORTS,
  trial: toTrial(
    TRIAL_NET.map((g) =>
      g.type === "liabilities" ? { ...g, lines: g.lines.map((l) => (l.code === "2210" ? { ...l, cents: l.cents - 125000 } : l)) } : g
    )
  ),
};


export function isEmptyReports(r: Reports): boolean {
  return r.trial.every((g) => g.lines.length === 0) && r.ledger.length === 0;
}

/**
 * The balance sheet is cumulative, so a period without entries still has one: it is empty only when no account has a
 * balance up to the date. The derived equity lines (retained earnings, net profit) have no code and are always there.
 */
export function isEmptyBalanceSheet(r: Reports): boolean {
  return [...r.balance.assets, ...r.balance.liabilities, ...r.balance.equity].every((l) => !l.code);
}

/** Totals of the trial balance: debit, credit, and whether they match. */
/** Grand totals of the trial balance: every account's debit and credit, not the net per account. */
export function trialTotals(groups: TrialGroup[]) {
  let debit = 0;
  let credit = 0;
  for (const g of groups) for (const l of g.lines) {
    debit += l.debitCents;
    credit += l.creditCents;
  }
  return { debit, credit, balanced: debit === credit };
}

export function statementTotals(r: Reports) {
  const income = sum(r.income.income);
  const expenses = sum(r.income.expenses);
  const assets = sum(r.balance.assets);
  const liabilitiesAndEquity = sum(r.balance.liabilities) + sum(r.balance.equity);
  return { income, expenses, net: income - expenses, assets, liabilitiesAndEquity, balanced: assets === liabilitiesAndEquity };
}

/** The ledger rows of one account, with the balances that frame them. */
export interface LedgerGroup {
  account: string;
  accountName: Bilingual;
  /** Balance on the day before the period. */
  openingCents: number;
  rows: LedgerLine[];
  /** Balance at the end of the period: the opening balance plus the period's movements. */
  closingCents: number;
}

/**
 * The ledger grouped by account, accounts by code, rows in date order within each. A running balance only means
 * something within one account, so it is never shown across a mix of accounts. Running balances here include the
 * opening balance; the API's start at zero on the period's first day.
 */
export function ledgerGroups(rows: LedgerLine[], opening: Record<string, number>): LedgerGroup[] {
  const byAccount = new Map<string, LedgerLine[]>();
  for (const r of rows) {
    const list = byAccount.get(r.account);
    if (list) list.push(r);
    else byAccount.set(r.account, [r]);
  }
  return [...byAccount.entries()]
    .sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }))
    .map(([account, list]) => {
      const openingCents = opening[account] ?? 0;
      const withOpening = list.map((r) => ({ ...r, runningCents: openingCents + r.runningCents }));
      return {
        account,
        accountName: list[0].accountName,
        openingCents,
        rows: withOpening,
        closingCents: withOpening[withOpening.length - 1].runningCents,
      };
    });
}

export function ledgerTotals(rows: LedgerLine[]) {
  return {
    debit: rows.reduce((s, r) => s + r.debitCents, 0),
    credit: rows.reduce((s, r) => s + r.creditCents, 0),
    count: rows.length,
  };
}
