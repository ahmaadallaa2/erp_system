import { apiRequest } from "../../lib/api";
import { DEBIT_TYPES, periodRange, type Bilingual, type Group, type LedgerLine, type Line, type Period, type Reports, type SectionType } from "./accountingData";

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
  debit: string;
  credit: string;
  running_balance: string;
}

const lines = (section: ApiSection): Line[] => section.accounts.map((a) => ({ code: a.code, name: both(a.name), cents: cents(a.balance) }));

/** A trial balance line is shown on its natural side: debit for assets and expenses, credit for the rest. */
function trialGroups(report: ApiTrialBalance): Group[] {
  const groups: Group[] = [];
  for (const section of report.sections) {
    const type = TYPES[section.account_type];
    if (!type || section.accounts.length === 0) continue;
    const debitSide = DEBIT_TYPES.has(type);
    groups.push({
      type,
      lines: section.accounts.map((a) => ({
        code: a.code,
        name: both(a.name),
        cents: debitSide ? cents(a.debit_balance) - cents(a.credit_balance) : cents(a.credit_balance) - cents(a.debit_balance),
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
    debitCents: cents(r.debit),
    creditCents: cents(r.credit),
    runningCents: cents(r.running_balance),
  }));
}

/** The four reports of a month, loaded together so the page shows one state for all of them. */
export async function loadReports(access: string, period: Period): Promise<Reports> {
  const { start, end } = periodRange(period);
  const query = `?start_date=${start}&end_date=${end}`;
  const [trial, income, balance, ledger] = await Promise.all([
    apiRequest<ApiTrialBalance>("/accounting/reports/trial-balance/" + query, access),
    apiRequest<ApiIncomeStatement>("/accounting/reports/income-statement/" + query, access),
    apiRequest<ApiBalanceSheet>("/accounting/reports/balance-sheet/" + query, access),
    apiRequest<ApiLedgerRow[]>("/accounting/reports/general-ledger/" + query, access),
  ]);
  return {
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
