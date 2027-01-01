import { apiRequest } from "../../lib/api";
import { dayBefore, periodRange, type Bilingual, type LedgerLine, type Line, type Period, type Reports, type SectionType, type TrialGroup } from "./accountingData";

/** Decimal strings from the API, as cents. */
const cents = (v: string): number => Math.round(Number(v) * 100);

/** The API has one name per account and partner, so it is used for both languages. */
const both = (name: string): Bilingual => ({ ar: name, en: name });

const TYPES: Record<string, SectionType> = {
  asset: "assets",
  liability: "liabilities",
  equity: "equity",
  income: "income",
  expense: "expenses",
};

const RETAINED: Bilingual = { ar: "أرباح مرحّلة", en: "Retained earnings" };
const NET_PROFIT: Bilingual = { ar: "صافي ربح الفترة", en: "Net profit for the period" };

interface ApiAccountLine {
  code: string;
  name: string;
  balance: string;
}
interface ApiTrialAccount extends ApiAccountLine {
  debit_balance: string;
  credit_balance: string;
}
interface ApiTrialSection {
  account_type: string;
  accounts: ApiTrialAccount[];
}
interface ApiSection {
  accounts: ApiAccountLine[];
  total: string;
}
interface ApiTrialBalance {
  sections: ApiTrialSection[];
}
interface ApiIncomeStatement {
  income: ApiSection;
  expenses: ApiSection;
}
interface ApiBalanceSheet {
  assets: ApiSection;
  liabilities: ApiSection;
  equity: ApiSection & { retained_earnings: string; net_profit: string };
}
interface ApiLedgerRow {
  date: string;
  entry_number: string;
  reference: string | null;
  account_code: string;
  account_name: string;
  partner: string | null;
  cost_center?: string | null;
  debit: string;
  credit: string;
  running_balance: string;
}

const lines = (section: ApiSection): Line[] => section.accounts.map((a) => ({ code: a.code, name: both(a.name), cents: cents(a.balance) }));

/** The trial balance keeps each account's debit and credit totals as the API gives them. */
function trialGroups(report: ApiTrialBalance): TrialGroup[] {
  const groups: TrialGroup[] = [];
  for (const section of report.sections) {
    const type = TYPES[section.account_type];
    if (!type || section.accounts.length === 0) continue;
    groups.push({
      type,
      lines: section.accounts.map((a) => ({
        code: a.code,
        name: both(a.name),
        debitCents: cents(a.debit_balance),
        creditCents: cents(a.credit_balance),
      })),
    });
  }
  return groups;
}

function ledgerLines(rows: ApiLedgerRow[]): LedgerLine[] {
  return rows.map((r) => ({
    date: r.date,
    entry: r.entry_number,
    ref: r.reference ?? "",
    account: r.account_code,
    accountName: both(r.account_name),
    partner: r.partner ? both(r.partner) : null,
    center: r.cost_center ?? "",
    debitCents: cents(r.debit),
    creditCents: cents(r.credit),
    runningCents: cents(r.running_balance),
  }));
}

/**
 * Each account's balance at the end of the opening report. The API signs `balance` by the account's normal balance,
 * the same sign as the ledger's running balance (GeneralLedgerReportService), so the two add up, contra accounts too.
 */
function openingBalances(report: ApiTrialBalance): Record<string, number> {
  const opening: Record<string, number> = {};
  for (const section of report.sections) for (const a of section.accounts) opening[a.code] = cents(a.balance);
  return opening;
}

/**
 * The four reports of a period, loaded together so the page shows one state for all of them. `center`: a cost center, or
 * "none"; only the income statement and the ledger can be of one.
 */
export async function loadReports(access: string, period: Period, center = ""): Promise<Reports> {
  const { start, end } = periodRange(period);
  const query = `?start_date=${start}&end_date=${end}`;
  const one = center && `&cost_center=${encodeURIComponent(center)}`;
  const [trial, income, balance, ledger, before] = await Promise.all([
    apiRequest<ApiTrialBalance>("/accounting/reports/trial-balance/" + query, access),
    apiRequest<ApiIncomeStatement>("/accounting/reports/income-statement/" + query + one, access),
    apiRequest<ApiBalanceSheet>("/accounting/reports/balance-sheet/" + query, access),
    apiRequest<ApiLedgerRow[]>("/accounting/reports/general-ledger/" + query + one, access),
    // Everything up to the day before the period: the ledger's opening balances.
    apiRequest<ApiTrialBalance>("/accounting/reports/trial-balance/?end_date=" + dayBefore(start), access),
  ]);
  return {
    opening: openingBalances(before),
    trial: trialGroups(trial),
    income: { income: lines(income.income), expenses: lines(income.expenses) },
    balance: {
      assets: lines(balance.assets),
      liabilities: lines(balance.liabilities),
      equity: [
        ...lines(balance.equity),
        { name: RETAINED, cents: cents(balance.equity.retained_earnings) },
        { name: NET_PROFIT, cents: cents(balance.equity.net_profit) },
      ],
    },
    ledger: ledgerLines(ledger),
  };
}
