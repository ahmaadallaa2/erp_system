import type { Filters, Metrics, MonthRow } from "./types";
import {
  CUST_CELL, INVENTORY_BY_SEGMENT, INVOICES, LOW_STOCK, MONTH_KEYS, PARTIAL_MONTH, PAY, PURCH, RECV, SALES,
  SALES_TOTAL, SEGMENTS, SEG_INDEX, TOP_CUSTOMERS, gOpex, gPay, gPurch, gRecv, gSales, prior, OPEX,
  type Growth,
} from "./data";

// Divide by |prev| so a move up from a negative value (a loss) still reads as an increase.
const pct = (cur: number, prev: number): number => (prev === 0 ? 0 : ((cur - prev) / Math.abs(prev)) * 100);

export function computeMetrics(f: Filters): Metrics {
  const idx = f.seg === "all" ? [0, 1, 2, 3] : [SEG_INDEX[f.seg]];
  const months: number[] = [];
  for (let m = f.from; m <= f.to; m++) months.push(m);

  const sum = (mat: number[][], mo: number) => idx.reduce((a, s) => a + mat[mo][s], 0);
  const sumG = (mat: number[][], mo: number, g: Growth) => idx.reduce((a, s) => a + prior(mat[mo][s], g(mo, s)), 0);

  let pSales = 0, pPurch = 0, pOpex = 0, pRecv = 0, pPay = 0;
  const rows: MonthRow[] = months.map((mo) => {
    const sales = sum(SALES, mo);
    const purchases = sum(PURCH, mo);
    const opex = sum(OPEX, mo);
    const ps = sumG(SALES, mo, gSales);
    const pp = sumG(PURCH, mo, gPurch);
    const po = sumG(OPEX, mo, gOpex);
    pSales += ps; pPurch += pp; pOpex += po;
    pRecv += sumG(RECV, mo, gRecv);
    pPay += sumG(PAY, mo, gPay);
    return {
      m: mo, key: MONTH_KEYS[mo], partial: mo === PARTIAL_MONTH,
      sales, purchases, opex,
      net: sales - purchases - opex, priorNet: ps - pp - po,
      recv: sum(RECV, mo), pay: sum(PAY, mo),
    };
  });

  const tot = (k: "sales" | "purchases" | "opex" | "recv" | "pay") => rows.reduce((a, r) => a + r[k], 0);
  const sales = tot("sales"), purchases = tot("purchases"), opex = tot("opex");
  const recv = tot("recv"), pay = tot("pay");
  const expenses = purchases + opex;
  const net = sales - expenses;
  const pNet = pSales - pPurch - pOpex;

  const balanceOf = (key: string) =>
    months.reduce((a, mo) => a + idx.reduce((b, s) => b + CUST_CELL[key][mo][s], 0), 0);
  const customers = TOP_CUSTOMERS.map((c) => ({ id: c.id, name: c.name, balance: balanceOf(c.id), pct: 0 }))
    .sort((a, b) => b.balance - a.balance)
    .map((c) => ({ ...c, pct: recv ? (c.balance / recv) * 100 : 0 }));
  const othersBal = balanceOf("others");

  // sales mix across all segments, so the selected one can be highlighted
  const mixTotal = months.reduce((a, mo) => a + SALES_TOTAL[mo], 0);
  const mix = SEGMENTS.map((s, i) => {
    const value = months.reduce((a, mo) => a + SALES[mo][i], 0);
    return { id: s.id, key: s.key, idx: i, value, pct: mixTotal ? (value / mixTotal) * 100 : 0 };
  });

  const shares: [string, number][] = [["opex.payroll", 0.56], ["opex.rent", 0.18], ["opex.freight", 0.16], ["opex.other", 0.1]];
  let usedO = 0;
  const opexBreakdown = shares.map((p, i) => {
    const value = i === shares.length - 1 ? opex - usedO : Math.round(opex * p[1]);
    usedO += value;
    return { key: p[0], value };
  });

  const segIds = idx.map((i) => SEGMENTS[i].id);
  const lowStock = LOW_STOCK.filter((i) => segIds.includes(i.seg));
  const inventoryTotal = segIds.reduce((a, id) => a + INVENTORY_BY_SEGMENT[id], 0);
  const drafts = INVOICES.filter(
    (i) => i.status === "draft" && segIds.includes(i.seg) && i.month >= f.from && i.month <= f.to
  );

  return {
    rows, sales, purchases, opex, expenses, net, recv, pay,
    trend: {
      sales: pct(sales, pSales), purchases: pct(purchases, pPurch), recv: pct(recv, pRecv),
      pay: pct(pay, pPay), net: pct(net, pNet),
    },
    customers, others: { balance: othersBal, pct: recv ? (othersBal / recv) * 100 : 0 },
    mix, opexBreakdown, lowStock, inventoryTotal,
    drafts, hasPartial: f.to >= PARTIAL_MONTH,
  };
}
