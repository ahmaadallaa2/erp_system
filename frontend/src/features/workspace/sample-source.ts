import { todayIso } from "../../lib/format";
import type {
  Invoice,
  InvoiceLine,
  JournalEntry,
  JournalLine,
  NewInvoice,
  Partner,
  Product,
  Snapshot,
  StockRow,
  Summary,
  Warehouse,
} from "./types";

/**
 * Sample workspace — a self-contained trading company that behaves like the
 * real ledger: posting writes balanced journal entries, moves stock, and
 * changes partner balances. It persists in localStorage only.
 */

const ACCOUNTS = {
  receivable: { code: "1200", name: "الذمم المدينة (العملاء)" },
  inventory: { code: "1300", name: "المخزون" },
  payable: { code: "2100", name: "الذمم الدائنة (الموردون)" },
  revenue: { code: "4100", name: "إيرادات المبيعات" },
  cogs: { code: "5100", name: "تكلفة البضاعة المباعة" },
} as const;

function daysAgo(days: number) {
  const date = new Date(`${todayIso()}T00:00:00`);
  date.setDate(date.getDate() - days);
  return date.toISOString().slice(0, 10);
}

let idCounter = 0;
function uid(prefix: string) {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}`;
}

const products: Product[] = [
  { id: "p-rice", name: "أرز بسمتي 5 كجم", sku: "GRN-0105", salePrice: 412, costPrice: 318 },
  { id: "p-oil", name: "زيت دوار الشمس 1.8 لتر", sku: "OIL-0218", salePrice: 189, costPrice: 142 },
  { id: "p-coffee", name: "حبوب قهوة أرابيكا 1 كجم", sku: "BEV-0310", salePrice: 1150, costPrice: 865 },
  { id: "p-olive", name: "زيت زيتون بكر ممتاز 750 مل", sku: "OIL-0475", salePrice: 465, costPrice: 351 },
  { id: "p-sugar", name: "سكر قصب 1 كجم", sku: "GRN-0122", salePrice: 46, costPrice: 34 },
  { id: "p-tea", name: "شاي أسود 450 جم", sku: "BEV-0145", salePrice: 138, costPrice: 97 },
];

const warehouses: Warehouse[] = [
  { id: "w-main", name: "مستودع 6 أكتوبر" },
  { id: "w-alex", name: "مستودع الإسكندرية" },
];

const partners: Partner[] = [
  { id: "c-delta", code: "C-1001", name: "دلتا هايبر ماركت", type: "customer", city: "طنطا", email: "purchasing@deltahyper.eg", phone: "+20 40 333 0192", balance: 0, creditLimit: 250000 },
  { id: "c-noor", code: "C-1002", name: "أسواق النور", type: "customer", city: "القاهرة", email: "orders@alnoor.eg", phone: "+20 2 2765 4410", balance: 0, creditLimit: 180000 },
  { id: "c-sinai", code: "C-1003", name: "فنادق ساحل سيناء", type: "customer", city: "شرم الشيخ", email: "fnb@sinaicoast.eg", phone: "+20 69 360 1188", balance: 0, creditLimit: 320000 },
  { id: "c-fresh", code: "C-1004", name: "القاهرة للأغذية الطازجة", type: "customer", city: "الجيزة", email: "ap@cairofresh.eg", phone: "+20 2 3571 0045", balance: 0, creditLimit: 90000 },
  { id: "s-grain", code: "S-2001", name: "شركة الإسكندرية للحبوب", type: "supplier", city: "الإسكندرية", email: "sales@alexgrain.eg", phone: "+20 3 480 2210", balance: 0, creditLimit: 0 },
  { id: "s-oils", code: "S-2002", name: "مصر للزيوت والدهون", type: "supplier", city: "مدينة السادات", email: "trade@misroils.eg", phone: "+20 48 260 7731", balance: 0, creditLimit: 0 },
  { id: "s-coffee", code: "S-2003", name: "شركة البحر الأحمر للبن", type: "supplier", city: "السويس", email: "accounts@redseacoffee.eg", phone: "+20 62 319 5520", balance: 0, creditLimit: 0 },
];

const openingBalances: Record<string, number> = {
  "c-delta": 18400,
  "c-noor": 9650,
  "c-sinai": 41200,
  "c-fresh": 0,
  "s-grain": 22800,
  "s-oils": 7400,
  "s-coffee": 0,
};

type StockSeed = { productId: string; warehouseId: string; quantity: number; reorderPoint: number };

const stockSeed: StockSeed[] = [
  { productId: "p-rice", warehouseId: "w-main", quantity: 640, reorderPoint: 200 },
  { productId: "p-oil", warehouseId: "w-main", quantity: 410, reorderPoint: 250 },
  { productId: "p-coffee", warehouseId: "w-main", quantity: 96, reorderPoint: 80 },
  { productId: "p-olive", warehouseId: "w-main", quantity: 58, reorderPoint: 90 },
  { productId: "p-sugar", warehouseId: "w-main", quantity: 1820, reorderPoint: 600 },
  { productId: "p-tea", warehouseId: "w-main", quantity: 300, reorderPoint: 120 },
  { productId: "p-rice", warehouseId: "w-alex", quantity: 160, reorderPoint: 150 },
  { productId: "p-oil", warehouseId: "w-alex", quantity: 120, reorderPoint: 150 },
  { productId: "p-sugar", warehouseId: "w-alex", quantity: 540, reorderPoint: 300 },
  { productId: "p-tea", warehouseId: "w-alex", quantity: 44, reorderPoint: 60 },
];

type InvoiceSeed = {
  kind: Invoice["kind"];
  number: string;
  partnerId: string;
  warehouseId: string;
  daysAgo: number;
  status: Invoice["status"];
  lines: Array<[productId: string, quantity: number, unitPrice?: number]>;
  notes?: string;
};

const invoiceSeed: InvoiceSeed[] = [
  { kind: "purchase", number: "PINV-2026-0087", partnerId: "s-grain", warehouseId: "w-main", daysAgo: 19, status: "posted", lines: [["p-rice", 300, 318], ["p-sugar", 900, 34]] },
  { kind: "sale", number: "INV-2026-0139", partnerId: "c-noor", warehouseId: "w-main", daysAgo: 17, status: "posted", lines: [["p-rice", 60], ["p-oil", 120], ["p-sugar", 400]] },
  { kind: "sale", number: "INV-2026-0141", partnerId: "c-sinai", warehouseId: "w-main", daysAgo: 14, status: "posted", lines: [["p-coffee", 24], ["p-olive", 36], ["p-tea", 80]] },
  { kind: "purchase", number: "PINV-2026-0091", partnerId: "s-oils", warehouseId: "w-alex", daysAgo: 12, status: "posted", lines: [["p-oil", 240, 142]] },
  { kind: "sale", number: "INV-2026-0143", partnerId: "c-delta", warehouseId: "w-alex", daysAgo: 10, status: "cancelled", lines: [["p-tea", 40]], notes: "مكررة من INV-2026-0144" },
  { kind: "sale", number: "INV-2026-0144", partnerId: "c-delta", warehouseId: "w-alex", daysAgo: 10, status: "posted", lines: [["p-tea", 40], ["p-rice", 90]] },
  { kind: "sale", number: "INV-2026-0146", partnerId: "c-fresh", warehouseId: "w-main", daysAgo: 6, status: "posted", lines: [["p-oil", 80], ["p-sugar", 300]] },
  { kind: "purchase", number: "PINV-2026-0094", partnerId: "s-coffee", warehouseId: "w-main", daysAgo: 4, status: "draft", lines: [["p-coffee", 60, 865]], notes: "بانتظار أوراق التخليص الجمركي" },
  { kind: "sale", number: "INV-2026-0148", partnerId: "c-delta", warehouseId: "w-main", daysAgo: 2, status: "draft", lines: [["p-coffee", 30], ["p-olive", 24], ["p-rice", 20]] },
  { kind: "sale", number: "INV-2026-0149", partnerId: "c-sinai", warehouseId: "w-main", daysAgo: 1, status: "draft", lines: [["p-tea", 120], ["p-sugar", 200]] },
];

function productById(snapshot: Pick<Snapshot, "products">, id: string) {
  return snapshot.products.find((product) => product.id === id);
}

function buildLines(seedLines: InvoiceSeed["lines"], kind: Invoice["kind"]): InvoiceLine[] {
  return seedLines.map(([productId, quantity, unitPrice]) => {
    const product = products.find((item) => item.id === productId)!;
    const price = unitPrice ?? (kind === "sale" ? product.salePrice : product.costPrice);
    return {
      id: uid("line"),
      productId,
      productName: product.name,
      quantity,
      unitPrice: price,
      total: round(quantity * price),
    };
  });
}

function round(value: number) {
  return Math.round(value * 100) / 100;
}

function journalFor(invoice: Invoice, snapshot: Pick<Snapshot, "products">, sequence: number): JournalEntry {
  const line = (account: { code: string; name: string }, debit: number, credit: number, partnerName: string | null = null): JournalLine => ({
    id: uid("jl"),
    accountCode: account.code,
    accountName: account.name,
    partnerName,
    debit: round(debit),
    credit: round(credit),
  });

  const lines: JournalLine[] = [];
  if (invoice.kind === "sale") {
    const cost = invoice.lines.reduce((sum, item) => sum + item.quantity * (productById(snapshot, item.productId)?.costPrice ?? 0), 0);
    lines.push(line(ACCOUNTS.receivable, invoice.total, 0, invoice.partnerName));
    lines.push(line(ACCOUNTS.revenue, 0, invoice.total));
    lines.push(line(ACCOUNTS.cogs, cost, 0));
    lines.push(line(ACCOUNTS.inventory, 0, cost));
  } else {
    lines.push(line(ACCOUNTS.inventory, invoice.total, 0));
    lines.push(line(ACCOUNTS.payable, 0, invoice.total, invoice.partnerName));
  }

  const totalDebit = round(lines.reduce((sum, item) => sum + item.debit, 0));
  const totalCredit = round(lines.reduce((sum, item) => sum + item.credit, 0));

  return {
    id: uid("je"),
    number: `JE-2026-${String(sequence).padStart(4, "0")}`,
    date: invoice.date,
    reference: invoice.number,
    description: invoice.kind === "sale" ? `Sale to ${invoice.partnerName}` : `Purchase from ${invoice.partnerName}`,
    invoiceId: invoice.id,
    lines,
    totalDebit,
    totalCredit,
  };
}

function applyStock(stock: StockRow[], invoice: Invoice, direction: 1 | -1) {
  const sign = invoice.kind === "purchase" ? 1 : -1;
  return stock.map((row) => {
    const moved = invoice.lines
      .filter((item) => item.productId === row.productId && row.warehouseName === invoice.warehouseName)
      .reduce((sum, item) => sum + item.quantity, 0);
    if (!moved) return row;
    const delta = moved * sign * direction;
    return { ...row, quantity: row.quantity + delta, available: row.available + delta };
  });
}

export function computeSummary(snapshot: Pick<Snapshot, "invoices" | "partners" | "stock">): Summary {
  const posted = snapshot.invoices.filter((invoice) => invoice.status === "posted");
  return {
    sales: round(posted.filter((invoice) => invoice.kind === "sale").reduce((sum, invoice) => sum + invoice.total, 0)),
    purchases: round(posted.filter((invoice) => invoice.kind === "purchase").reduce((sum, invoice) => sum + invoice.total, 0)),
    receivable: round(snapshot.partners.filter((partner) => partner.type === "customer").reduce((sum, partner) => sum + partner.balance, 0)),
    payable: round(snapshot.partners.filter((partner) => partner.type === "supplier").reduce((sum, partner) => sum + partner.balance, 0)),
    inventoryItems: snapshot.stock.length,
    inventoryQuantity: snapshot.stock.reduce((sum, row) => sum + row.quantity, 0),
    lowStock: snapshot.stock.filter((row) => row.quantity <= row.reorderPoint).length,
  };
}

function withBalances(partnerList: Partner[], invoices: Invoice[]) {
  return partnerList.map((partner) => {
    const fromInvoices = invoices
      .filter((invoice) => invoice.status === "posted" && invoice.partnerId === partner.id)
      .reduce((sum, invoice) => sum + invoice.total, 0);
    return { ...partner, balance: round((openingBalances[partner.id] ?? 0) + fromInvoices) };
  });
}

export function createSampleSnapshot(): Snapshot {
  const base = { products };
  let stock: StockRow[] = stockSeed.map((seed) => {
    const product = products.find((item) => item.id === seed.productId)!;
    const warehouse = warehouses.find((item) => item.id === seed.warehouseId)!;
    return {
      id: `st-${seed.productId}-${seed.warehouseId}`,
      productId: product.id,
      productName: product.name,
      sku: product.sku,
      warehouseName: warehouse.name,
      quantity: seed.quantity,
      available: seed.quantity,
      reorderPoint: seed.reorderPoint,
    };
  });

  const journal: JournalEntry[] = [];
  const invoices: Invoice[] = invoiceSeed.map((seed) => {
    const partner = partners.find((item) => item.id === seed.partnerId)!;
    const warehouse = warehouses.find((item) => item.id === seed.warehouseId)!;
    const lines = buildLines(seed.lines, seed.kind);
    return {
      id: uid("inv"),
      kind: seed.kind,
      number: seed.number,
      partnerId: partner.id,
      partnerName: partner.name,
      warehouseId: warehouse.id,
      warehouseName: warehouse.name,
      date: daysAgo(seed.daysAgo),
      status: seed.status,
      total: round(lines.reduce((sum, item) => sum + item.total, 0)),
      lines,
      journalEntryId: null,
      notes: seed.notes ?? null,
    };
  });

  // Stock seeds describe today's position, so posted history is already
  // reflected in them; only journal entries need to be written.
  invoices.forEach((invoice) => {
    if (invoice.status !== "posted") return;
    const entry = journalFor(invoice, base, 210 + journal.length);
    invoice.journalEntryId = entry.id;
    journal.push(entry);
  });

  stock = stock.map((row) => ({ ...row }));
  const partnerList = withBalances(partners, invoices);
  const snapshot: Snapshot = {
    currency: "EGP",
    summary: computeSummary({ invoices, partners: partnerList, stock }),
    invoices: invoices.sort(byDateDesc),
    partners: partnerList,
    products,
    warehouses,
    stock,
    journal: journal.sort(byDateDesc),
  };
  return snapshot;
}

function byDateDesc<T extends { date: string }>(a: T, b: T) {
  return b.date.localeCompare(a.date);
}

export function postSampleInvoice(snapshot: Snapshot, invoiceId: string): Snapshot {
  const invoice = snapshot.invoices.find((item) => item.id === invoiceId);
  if (!invoice || invoice.status !== "draft") return snapshot;

  const sequence = 210 + snapshot.journal.length;
  const postedInvoice: Invoice = { ...invoice, status: "posted" };
  const entry = journalFor(postedInvoice, snapshot, sequence);
  postedInvoice.journalEntryId = entry.id;

  const invoices = snapshot.invoices.map((item) => (item.id === invoiceId ? postedInvoice : item));
  const stock = applyStock(snapshot.stock, postedInvoice, 1);
  const partnerList = snapshot.partners.map((partner) =>
    partner.id === postedInvoice.partnerId ? { ...partner, balance: round(partner.balance + postedInvoice.total) } : partner
  );

  return {
    ...snapshot,
    invoices,
    stock,
    partners: partnerList,
    journal: [entry, ...snapshot.journal],
    summary: computeSummary({ invoices, partners: partnerList, stock }),
  };
}

export function createSampleInvoice(snapshot: Snapshot, draft: NewInvoice): { snapshot: Snapshot; invoice: Invoice } {
  const partner = snapshot.partners.find((item) => item.id === draft.partnerId);
  const warehouse = snapshot.warehouses.find((item) => item.id === draft.warehouseId);
  if (!partner || !warehouse) throw new Error("Choose a partner and a warehouse before saving.");

  const lines: InvoiceLine[] = draft.lines.map((item) => {
    const product = productById(snapshot, item.productId);
    return {
      id: uid("line"),
      productId: item.productId,
      productName: product?.name ?? "Unknown product",
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      total: round(item.quantity * item.unitPrice),
    };
  });

  const prefix = draft.kind === "sale" ? "INV" : "PINV";
  const existing = snapshot.invoices
    .filter((item) => item.kind === draft.kind)
    .map((item) => Number.parseInt(item.number.split("-").pop() ?? "0", 10))
    .filter(Number.isFinite);
  const next = (existing.length ? Math.max(...existing) : 0) + 1;

  const invoice: Invoice = {
    id: uid("inv"),
    kind: draft.kind,
    number: `${prefix}-2026-${String(next).padStart(4, "0")}`,
    partnerId: partner.id,
    partnerName: partner.name,
    warehouseId: warehouse.id,
    warehouseName: warehouse.name,
    date: draft.date,
    status: "draft",
    total: round(lines.reduce((sum, item) => sum + item.total, 0)),
    lines,
    journalEntryId: null,
    notes: draft.notes.trim() || null,
  };

  const invoices = [invoice, ...snapshot.invoices].sort(byDateDesc);
  return { snapshot: { ...snapshot, invoices }, invoice };
}
