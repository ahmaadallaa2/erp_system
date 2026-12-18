import { describe, expect, it } from "vitest";
import { dayBefore, ledgerGroups, periodLabel, periodOptions, periodRange, trialTotals, type LedgerLine } from "./accountingData";

const row = (account: string, date: string, debitCents: number, creditCents: number, runningCents: number): LedgerLine => ({
  date,
  entry: "JE-" + date,
  ref: "SINV-00001",
  account,
  accountName: { ar: "حساب " + account, en: "Account " + account },
  partner: null,
  debitCents,
  creditCents,
  runningCents,
});

describe("periodRange", () => {
  it("covers a whole month, including February in a leap year", () => {
    expect(periodRange("2026-12")).toEqual({ start: "2026-12-01", end: "2026-12-31" });
    expect(periodRange("2028-02")).toEqual({ start: "2028-02-01", end: "2028-02-29" });
    expect(periodRange("2026-02")).toEqual({ start: "2026-02-01", end: "2026-02-28" });
  });

  it("covers a quarter", () => {
    expect(periodRange("2026-Q1")).toEqual({ start: "2026-01-01", end: "2026-03-31" });
    expect(periodRange("2026-Q4")).toEqual({ start: "2026-10-01", end: "2026-12-31" });
  });

  it("covers a whole year, and the year to date ends today", () => {
    expect(periodRange("2025-Y")).toEqual({ start: "2025-01-01", end: "2025-12-31" });
    expect(periodRange("2026-YTD", new Date(2026, 11, 18))).toEqual({ start: "2026-01-01", end: "2026-12-18" });
  });
});

describe("dayBefore", () => {
  it("crosses month and year ends", () => {
    expect(dayBefore("2026-10-01")).toBe("2026-09-30");
    expect(dayBefore("2026-01-01")).toBe("2025-12-31");
    expect(dayBefore("2028-03-01")).toBe("2028-02-29");
  });
});

describe("periodOptions", () => {
  it("lists the year to date, four quarters, last year and twelve months", () => {
    const options = periodOptions(new Date(2026, 11, 18));
    expect(options.slice(0, 6)).toEqual(["2026-YTD", "2026-Q4", "2026-Q3", "2026-Q2", "2026-Q1", "2025-Y"]);
    expect(options.slice(6)).toHaveLength(12);
    expect(options[6]).toBe("2026-12");
    expect(options[17]).toBe("2026-01");
  });

  it("reaches into last year early in the year", () => {
    const options = periodOptions(new Date(2027, 1, 10));
    expect(options.slice(1, 5)).toEqual(["2027-Q1", "2026-Q4", "2026-Q3", "2026-Q2"]);
    expect(options.slice(6, 9)).toEqual(["2027-02", "2027-01", "2026-12"]);
  });
});

describe("periodLabel", () => {
  it("names each kind of period", () => {
    expect(periodLabel("2026-Q4", "en")).toBe("Q4 2026");
    expect(periodLabel("2026-YTD", "en")).toBe("2026 to date");
    expect(periodLabel("2025-Y", "en")).toBe("Full year 2025");
    expect(periodLabel("2026-10", "en")).toBe("October 2026");
    expect(periodLabel("2026-Q1", "ar")).toBe("الربع الأول 2026");
  });
});

describe("ledgerGroups", () => {
  it("adds the opening balance to the API's running balance, which starts at zero", () => {
    // December 2026 in the test data: inventory opened at 474,146.00, and the period's sales took 4,374.00 out.
    // Without the opening balance the page showed -4,374.00 as inventory's balance.
    const [inventory] = ledgerGroups([row("1004", "2026-12-04", 0, 437400, -437400)], { "1004": 47414600 });
    expect(inventory.openingCents).toBe(47414600);
    expect(inventory.rows[0].runningCents).toBe(46977200);
    expect(inventory.closingCents).toBe(46977200);
  });

  it("keeps each account apart, ordered by code as numbers", () => {
    const groups = ledgerGroups(
      [row("4001", "2026-12-01", 0, 100, 100), row("1003", "2026-12-01", 100, 0, 100), row("1010", "2026-12-02", 50, 0, 50), row("1003", "2026-12-03", 20, 0, 120)],
      {}
    );
    expect(groups.map((g) => g.account)).toEqual(["1003", "1010", "4001"]);
    expect(groups[0].rows).toHaveLength(2);
    expect(groups[0].closingCents).toBe(120);
  });

  it("treats an account with no earlier entries as opening at zero", () => {
    const [g] = ledgerGroups([row("5001", "2026-12-01", 300, 0, 300)], { "1004": 999 });
    expect(g.openingCents).toBe(0);
    expect(g.closingCents).toBe(300);
  });

  it("returns nothing for an empty ledger", () => {
    expect(ledgerGroups([], { "1004": 10 })).toEqual([]);
  });
});

describe("trialTotals", () => {
  it("sums each side and says whether they match", () => {
    const line = (debitCents: number, creditCents: number) => ({ code: "1", name: { ar: "", en: "" }, debitCents, creditCents });
    expect(trialTotals([{ type: "assets", lines: [line(973100, 0), line(0, 437400)] }, { type: "income", lines: [line(0, 973100)] }, { type: "expenses", lines: [line(437400, 0)] }])).toEqual({
      debit: 1410500,
      credit: 1410500,
      balanced: true,
    });
    expect(trialTotals([{ type: "assets", lines: [line(100, 0)] }]).balanced).toBe(false);
  });
});
