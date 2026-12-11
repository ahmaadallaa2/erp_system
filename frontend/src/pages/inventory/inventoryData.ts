/*
 * Models of the Inventory lists and the sample used by the design previews (Figma inventory_page, frames A and B).
 * The page loads its lists from the API (see inventoryApi.ts). A balance is per product and warehouse. The API does
 * not expose branch names, so the lists are grouped by warehouse (a "place"); the sample uses two branches.
 */
import { octoberDate } from "../invoices/lib/data";

export type StockStatus = "in" | "low" | "out";
export type MoveType = "in" | "out" | "transfer";

export interface Named {
  ar: string;
  en: string;
}

/** A warehouse (or, in the sample, a branch): where stock is kept. */
export interface Place {
  id: string;
  name: Named;
}

type SamplePlaceId = "main" | "second";

export const SAMPLE_PLACES: Place[] = [
  { id: "main", name: { ar: "الفرع الرئيسي", en: "Main branch" } },
  { id: "second", name: { ar: "الفرع الثاني", en: "Second branch" } },
];

/** Units, with the English plural shown after a quantity ("120 cartons"). */
const UNITS = {
  carton: { ar: "كرتونة", en: "cartons" },
  pack: { ar: "رزمة", en: "packs" },
  roll: { ar: "رول", en: "rolls" },
  pcs: { ar: "قطعة", en: "pcs" },
  can: { ar: "عبوة", en: "packs" },
  spool: { ar: "بكرة", en: "spools" },
  box: { ar: "علبة", en: "boxes" },
} satisfies Record<string, Named>;
type UnitId = keyof typeof UNITS;

export interface Balance {
  /** One row per product and warehouse. */
  id: string;
  code: string; // "P-001"
  name: Named;
  /** Id of the place (warehouse) holding the stock. */
  branch: string;
  status: StockStatus;
  qty: number;
  unit: Named;
  /** Quantity × average cost, in cents. */
  valueCents: number;
}

const item = (code: string, ar: string, en: string, branch: SamplePlaceId, status: StockStatus, qty: number, unit: UnitId, valueCents: number): Balance => ({
  id: code,
  code,
  name: { ar, en },
  branch,
  status,
  qty,
  unit: UNITS[unit],
  valueCents,
});

/** The ten rows drawn in frame A. */
const FIGMA_BALANCES: Balance[] = [
  item("P-001", "كراتين شحن", "Shipping boxes", "main", "in", 120, "carton", 1440000),
  item("P-002", "أكياس تغليف", "Packaging bags", "main", "low", 5, "pack", 27500),
  item("P-003", "شريط لاصق", "Adhesive tape", "second", "out", 0, "roll", 0),
  item("P-004", "ملصقات", "Labels", "main", "in", 860, "pcs", 172000),
  item("P-005", "زجاجات 500 مل", "500 ml bottles", "main", "in", 2400, "pcs", 1920000),
  item("P-006", "أغطية بلاستيك", "Plastic caps", "second", "in", 1150, "pcs", 230000),
  item("P-007", "ورق طباعة", "Printing paper", "main", "low", 18, "pack", 126000),
  item("P-008", "مواد تنظيف", "Cleaning supplies", "second", "in", 64, "can", 384000),
  item("P-009", "خيط تغليف", "Packing twine", "main", "in", 210, "spool", 252000),
  item("P-010", "مناديل ورقية", "Paper tissues", "second", "in", 330, "box", 495000),
];

/** Names for the generated rows P-011 to P-086. */
const MORE: [string, string, UnitId][] = [
  ["أكواب ورقية", "Paper cups", "box"],
  ["أطباق بلاستيك", "Plastic plates", "pack"],
  ["قفازات", "Gloves", "box"],
  ["أكياس قمامة", "Garbage bags", "roll"],
  ["صناديق تخزين", "Storage boxes", "pcs"],
  ["مناشف ورقية", "Paper towels", "roll"],
  ["أقلام", "Pens", "box"],
  ["دفاتر", "Notebooks", "pcs"],
  ["بطاريات", "Batteries", "pack"],
  ["لمبات", "Light bulbs", "pcs"],
  ["معطر جو", "Air freshener", "can"],
  ["صابون سائل", "Liquid soap", "can"],
  ["أكياس ورقية", "Paper bags", "pack"],
  ["علب كرتون صغيرة", "Small cartons", "carton"],
  ["فلين تغليف", "Packing foam", "roll"],
  ["مشابك", "Clips", "box"],
  ["أشرطة طابعة", "Printer ribbons", "pcs"],
  ["أحبار", "Ink cartridges", "pcs"],
  ["ملفات", "Folders", "pack"],
];

const TOTAL_VALUE_CENTS = 148630050; // 1,486,300.50 in the frames
const LOW_CODES = new Set([17, 29, 44, 58, 71]); // with P-002 and P-007: 7 low items
const OUT_CODES = new Set([36, 63]);

function buildBalances(): Balance[] {
  const more: Balance[] = [];
  for (let n = 11; n <= 86; n++) {
    const [ar, en, unit] = MORE[(n - 11) % MORE.length];
    const status: StockStatus = LOW_CODES.has(n) ? "low" : OUT_CODES.has(n) ? "out" : "in";
    const qty = status === "out" ? 0 : status === "low" ? 3 + (n % 9) : 40 + ((n * 137) % 1900);
    more.push(item("P-" + String(n).padStart(3, "0"), ar, en, n % 3 === 0 ? "second" : "main", status, qty, unit, qty * (300 + ((n * 53) % 1800))));
  }
  // Scale the generated values so the total matches the frames exactly.
  const target = TOTAL_VALUE_CENTS - FIGMA_BALANCES.reduce((s, r) => s + r.valueCents, 0);
  const raw = more.reduce((s, r) => s + r.valueCents, 0);
  more.forEach((r) => (r.valueCents = Math.round((r.valueCents * target) / raw)));
  more[0].valueCents += target - more.reduce((s, r) => s + r.valueCents, 0);
  return [...FIGMA_BALANCES, ...more];
}

export const SAMPLE_BALANCES: Balance[] = buildBalances();

export interface Movement {
  no: string; // "ST-0042"
  /** Date as YYYY-MM-DD. */
  date: string;
  type: MoveType;
  /** Id of the place; for a transfer, the source. */
  branch: string;
  /** Transfers only: the destination place. */
  to?: string;
  items: number;
  /** The invoice behind the movement; transfers have none. */
  ref: string | null;
}

const move = (n: number, day: number, type: MoveType, branch: SamplePlaceId, items: number, ref: string | null, to?: SamplePlaceId): Movement => ({
  no: "ST-" + String(n).padStart(4, "0"),
  date: octoberDate(day),
  type,
  branch,
  to,
  items,
  ref,
});

function buildMovements(): Movement[] {
  const list: Movement[] = [
    move(42, 26, "in", "main", 3, "PUR-0127"),
    move(41, 26, "out", "main", 2, "INV-0127"),
    move(40, 25, "transfer", "main", 4, null, "second"),
    move(39, 25, "in", "second", 1, "PUR-0126"),
    move(38, 24, "out", "second", 5, "INV-0126"),
    move(37, 23, "in", "main", 2, "PUR-0125"),
    move(36, 22, "out", "main", 3, "INV-0125"),
    move(35, 20, "transfer", "second", 2, null, "main"),
    move(34, 19, "in", "main", 6, "PUR-0123"),
    move(33, 17, "out", "second", 1, "INV-0123"),
  ];
  // ST-0032 to ST-0010: 33 movements in all.
  let pur = 122;
  let inv = 122;
  for (let n = 32; n >= 10; n--) {
    const type: MoveType = n % 7 === 0 ? "transfer" : n % 2 === 0 ? "in" : "out";
    const branch: SamplePlaceId = n % 3 === 0 ? "second" : "main";
    const ref = type === "in" ? "PUR-" + String(pur--).padStart(4, "0") : type === "out" ? "INV-" + String(inv--).padStart(4, "0") : null;
    list.push(move(n, Math.max(1, Math.ceil((n * 16) / 32)), type, branch, 1 + (n % 6), ref, type === "transfer" ? (branch === "main" ? "second" : "main") : undefined));
  }
  return list;
}

export const SAMPLE_MOVEMENTS: Movement[] = buildMovements();
