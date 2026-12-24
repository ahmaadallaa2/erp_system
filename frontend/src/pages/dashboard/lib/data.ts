/*
 * Sample data for the dashboard (a trading company that sells auto parts, Jul-Dec 2025).
 * It is not wired to the backend yet. It is built from a small set of monthly totals so the default view
 * (Jul-Dec, all segments) always reconciles:
 *   sales 2,845,000 · purchases 1,620,000 · expenses 1,950,000 · net profit 895,000
 * Replace this module with reporting endpoints when they exist; the components only read the object
 * returned by computeMetrics().
 *
 * The accounting rules this page will need (COGS at sale time, document vs payment status, company
 * currency) are in docs/accounting-data-model.md.
 */
import type { Invoice, LowStockItem } from "./types";

export const MONTH_KEYS = ["m.jul", "m.aug", "m.sep", "m.oct", "m.nov", "m.dec"];
export const PARTIAL_MONTH = 5; // December is still running
export const PARTIAL_DAY = 14;
export const YEAR = 2025;

export const SEGMENTS = [
  { id: "oils", key: "seg.oils" },
  { id: "filters", key: "seg.filters" },
  { id: "mech", key: "seg.mech" },
  { id: "elec", key: "seg.elec" },
];
export const SEG_INDEX: Record<string, number> = { oils: 0, filters: 1, mech: 2, elec: 3 };

export const BRANCHES = [
  { id: "all", key: "branch.all" },
  { id: "riyadh", key: "branch.riyadh" },
  { id: "jeddah", key: "branch.jeddah" },
  { id: "dammam", key: "branch.dammam" },
];
const BRANCH_IDS = ["riyadh", "jeddah", "dammam"];

const SALES_TOTAL = [430000, 465000, 520000, 560000, 585000, 285000];
const PURCH_TOTAL = [255000, 270000, 290000, 310000, 330000, 165000];
const OPEX_TOTAL = [52000, 54000, 55000, 56000, 58000, 55000];
const PAY_TOTAL = [8000, 14500, 25000, 38000, 62000, 91000];

// percentage split between segments [oils, filters, mech, elec]
const SALES_SHARE = [
  [32, 19, 37, 12],
  [29, 19, 35, 17],
  [28, 20, 34, 18],
  [31, 19, 32, 18],
  [30, 21, 31, 18],
  [32, 20, 30, 18],
];
const PURCH_SHARE = [
  [22, 13, 37, 28], // July: big battery stock-up, a loss month for that segment
  [28, 17, 38, 17],
  [29, 17, 36, 18],
  [30, 18, 34, 18],
  [31, 19, 33, 17],
  [31, 19, 32, 18],
];

/** Split `total` by percentage shares, rounding to 50 and giving the remainder to the last bucket. */
function allocate(total: number, shares: number[]): number[] {
  const out: number[] = [];
  let used = 0;
  shares.forEach((sh, i) => {
    if (i === shares.length - 1) {
      out.push(total - used);
    } else {
      const v = Math.round((total * sh) / 100 / 50) * 50;
      out.push(v);
      used += v;
    }
  });
  return out;
}

export const SALES = SALES_TOTAL.map((t, m) => allocate(t, SALES_SHARE[m]));
export const PURCH = PURCH_TOTAL.map((t, m) => allocate(t, PURCH_SHARE[m]));
export const OPEX = OPEX_TOTAL.map((t, m) => allocate(t, SALES_SHARE[m]));
export const PAY = PAY_TOTAL.map((t, m) => allocate(t, PURCH_SHARE[m]));
export { SALES_TOTAL };

// growth of this year vs the same period last year (deterministic, varied)
export type Growth = (m: number, s: number) => number;
export const gSales: Growth = (m, s) => (6 + ((m * 7 + s * 5) % 9)) / 100;
export const gPurch: Growth = (m, s) => (3 + ((m * 5 + s * 3) % 7)) / 100;
export const gOpex: Growth = () => 0.04;
export const gRecv: Growth = (m, s) => (3 + ((m * 3 + s * 2) % 7)) / 100;
export const gPay: Growth = (m, s) => -(4 + ((m * 2 + s * 3) % 8)) / 100;
export const prior = (cur: number, g: number): number => Math.round(cur / (1 + g));

/* customers: customer and supplier names are sample data (Arabic only) */
export const TOP_CUSTOMERS = [
  { id: "c1", name: "شركة الأفق للنقل البري" },
  { id: "c2", name: "مؤسسة النخبة للسيارات" },
  { id: "c3", name: "ورشة الريان الفنية" },
  { id: "c4", name: "شركة بوابة الخليج للتجارة" },
  { id: "c5", name: "مجموعة الصقر للمقاولات" },
];
export const OTHER_CUSTOMER_COUNT = 31;
const OTHER_NAMES = [
  "مركز السرعة لصيانة السيارات", "مؤسسة المسار للنقل", "ورشة الأمانة للسيارات",
  "شركة الوسام للتجهيزات", "مؤسسة الندى للتجارة", "مركز الفارس للخدمة",
  "شركة رواد الطريق", "ورشة التميز الحديثة", "مؤسسة الجسر للمقاولات", "شركة المدار لقطع الغيار",
];
const SUPPLIERS = [
  "مورد الخليج لقطع الغيار", "مؤسسة الأفق للمقاولات", "شركة الزيوت الوطنية",
  "مصنع الشرق للفلاتر", "مستودع الصحراء للتوريد", "مؤسسة البطاريات الحديثة",
];

// outstanding balance by month the invoices were issued (Jul -> Dec)
const CUST_BAL: Record<string, number[]> = {
  c1: [0, 8000, 12000, 18000, 30000, 30000], // 98,000
  c2: [0, 0, 10500, 16000, 28000, 28000], // 82,500
  c3: [5000, 6000, 8000, 12000, 15000, 15000], // 61,000
  c4: [0, 4500, 7000, 10000, 14000, 12000], // 47,500
  c5: [3000, 4000, 6000, 8000, 9000, 6000], // 36,000
  others: [6000, 9000, 12000, 16000, 24000, 23000], // 90,000
};
const CUST_KEYS = ["c1", "c2", "c3", "c4", "c5", "others"];
export const CUST_CELL: Record<string, number[][]> = {};
CUST_KEYS.forEach((k) => {
  CUST_CELL[k] = CUST_BAL[k].map((v, m) => allocate(v, SALES_SHARE[m]));
});
export const RECV = SALES_TOTAL.map((_, m) =>
  [0, 1, 2, 3].map((s) => CUST_KEYS.reduce((a, k) => a + CUST_CELL[k][m][s], 0))
);

/* inventory */
export const INVENTORY_BY_SEGMENT: Record<string, number> = { oils: 22, filters: 19, mech: 31, elec: 14 };
// low-stock items, most critical first (qty / minimum)
export const LOW_STOCK: LowStockItem[] = [
  { key: "stock.oil5w30", seg: "oils", qty: 6, min: 40, unit: "unit.can" },
  { key: "stock.airFilter", seg: "filters", qty: 9, min: 30, unit: "unit.piece" },
  { key: "stock.coolant", seg: "oils", qty: 8, min: 24, unit: "unit.pack" },
  { key: "stock.oilFilter", seg: "filters", qty: 14, min: 36, unit: "unit.piece" },
  { key: "stock.brakeFluid", seg: "oils", qty: 11, min: 24, unit: "unit.pack" },
  { key: "stock.brakePads", seg: "mech", qty: 12, min: 25, unit: "unit.set" },
  { key: "stock.battery", seg: "elec", qty: 7, min: 14, unit: "unit.piece" },
];

/* invoices */
const DAYS_IN_MONTH = [31, 31, 30, 31, 30, PARTIAL_DAY];
const CUM_DAYS = [0, 31, 62, 92, 123, 153];
const TODAY_ORD = CUM_DAYS[PARTIAL_MONTH] + PARTIAL_DAY - 1;

function mulberry(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Raw = Omit<Invoice, "no" | "branch">;
type Unbranched = Omit<Invoice, "branch">;

function buildSales(): Unbranched[] {
  const rand = mulberry(20251214);
  const pool = TOP_CUSTOMERS.map((c, i) => ({ name: c.name, w: [3, 2.5, 2, 1.5, 1.2][i] })).concat(
    OTHER_NAMES.map((n) => ({ name: n, w: 0.6 }))
  );
  const totalW = pool.reduce((a, p) => a + p.w, 0);
  function pick(): string {
    let x = rand() * totalW;
    for (let i = 0; i < pool.length; i++) {
      x -= pool[i].w;
      if (x <= 0) return pool[i].name;
    }
    return pool[0].name;
  }
  const raw: Raw[] = [];
  for (let m = 0; m < 6; m++) {
    for (let s = 0; s < 4; s++) {
      const total = SALES[m][s];
      const n = 4 + Math.floor(rand() * 4) + (total > 150000 ? 1 : 0);
      const weights: number[] = [];
      for (let k = 0; k < n; k++) weights.push(0.55 + rand());
      const sw = weights.reduce((a, b) => a + b, 0);
      let used = 0;
      for (let i = 0; i < n; i++) {
        const amount = i === n - 1 ? total - used : Math.round((total * weights[i]) / sw / 25) * 25;
        used += amount;
        const day = 1 + Math.floor(rand() * DAYS_IN_MONTH[m]);
        const ord = CUM_DAYS[m] + day - 1;
        const age = TODAY_ORD - ord;
        const pPaid = age > 75 ? 0.96 : age > 45 ? 0.86 : age > 20 ? 0.62 : 0.28;
        const status = rand() < pPaid ? "paid" : age > 30 ? "overdue" : "due";
        raw.push({ kind: "sale", month: m, day, ord, customer: pick(), seg: SEGMENTS[s].id, amount, status });
      }
    }
  }
  raw.sort((a, b) => a.ord - b.ord);
  return raw.map((r, i) => ({ ...r, no: "INV-" + (10241 + i) }));
}

function buildPurchases(): Unbranched[] {
  const rand = mulberry(20251215);
  const raw: Raw[] = [];
  for (let m = 0; m < 6; m++) {
    for (let s = 0; s < 4; s++) {
      const total = PURCH[m][s];
      const n = 2 + Math.floor(rand() * 3);
      const weights: number[] = [];
      for (let k = 0; k < n; k++) weights.push(0.55 + rand());
      const sw = weights.reduce((a, b) => a + b, 0);
      let used = 0;
      for (let i = 0; i < n; i++) {
        const amount = i === n - 1 ? total - used : Math.round((total * weights[i]) / sw / 25) * 25;
        used += amount;
        const day = 1 + Math.floor(rand() * DAYS_IN_MONTH[m]);
        const ord = CUM_DAYS[m] + day - 1;
        const age = TODAY_ORD - ord;
        const pPaid = age > 45 ? 0.9 : age > 20 ? 0.6 : 0.3;
        const status = rand() < pPaid ? "paid" : age > 30 ? "overdue" : "due";
        raw.push({
          kind: "purchase", month: m, day, ord,
          customer: SUPPLIERS[Math.floor(rand() * SUPPLIERS.length)],
          seg: SEGMENTS[s].id, amount, status,
        });
      }
    }
  }
  raw.sort((a, b) => a.ord - b.ord);
  return raw.map((r, i) => ({ ...r, no: "PUR-" + (1101 + i) }));
}

const DRAFTS: Unbranched[] = [
  { no: "DRF-0034", kind: "sale", month: 5, day: 12, customer: "شركة الأفق للنقل البري", seg: "oils", amount: 42300, status: "draft", ord: 164 },
  { no: "DRF-0033", kind: "sale", month: 5, day: 10, customer: "ورشة الريان الفنية", seg: "filters", amount: 18750, status: "draft", ord: 162 },
  { no: "DRF-0032", kind: "sale", month: 5, day: 8, customer: "مؤسسة النخبة للسيارات", seg: "mech", amount: 67200, status: "draft", ord: 160 },
  { no: "DRF-0031", kind: "sale", month: 4, day: 29, customer: "مجموعة الصقر للمقاولات", seg: "elec", amount: 24900, status: "draft", ord: 149 },
];

/** Sample data has no branch field, so each transaction gets a stable branch from its number. */
function branchOf(no: string): string {
  let sum = 0;
  for (let i = 0; i < no.length; i++) sum += no.charCodeAt(i);
  return BRANCH_IDS[sum % BRANCH_IDS.length];
}

export const INVOICES: Invoice[] = [...buildSales(), ...DRAFTS, ...buildPurchases()].map((i) => ({
  ...i,
  branch: branchOf(i.no),
}));

export function fmtDate(inv: { day: number; month: number }): string {
  return String(inv.day).padStart(2, "0") + "/" + String(inv.month + 7).padStart(2, "0") + "/" + YEAR;
}
