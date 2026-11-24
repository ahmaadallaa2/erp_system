export type InvoiceKind = "sale" | "purchase";
export type InvoiceStatus = "draft" | "posted" | "cancelled";
export type PartnerType = "customer" | "supplier";

export type InvoiceLine = {
  id: string;
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  total: number;
};

export type Invoice = {
  id: string;
  kind: InvoiceKind;
  number: string;
  partnerId: string;
  partnerName: string;
  warehouseId: string;
  warehouseName: string;
  date: string;
  status: InvoiceStatus;
  total: number;
  lines: InvoiceLine[];
  journalEntryId: string | null;
  notes: string | null;
};

export type Partner = {
  id: string;
  code: string;
  name: string;
  type: PartnerType;
  city: string | null;
  email: string | null;
  phone: string | null;
  balance: number;
  creditLimit: number;
};

export type Product = {
  id: string;
  name: string;
  sku: string;
  salePrice: number;
  costPrice: number;
};

export type Warehouse = {
  id: string;
  name: string;
};

export type StockRow = {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  warehouseName: string;
  quantity: number;
  available: number;
  reorderPoint: number;
};

export type JournalLine = {
  id: string;
  accountCode: string;
  accountName: string;
  partnerName: string | null;
  debit: number;
  credit: number;
};

export type JournalEntry = {
  id: string;
  number: string;
  date: string;
  reference: string | null;
  description: string | null;
  invoiceId: string | null;
  lines: JournalLine[];
  totalDebit: number;
  totalCredit: number;
};

export type Summary = {
  sales: number;
  purchases: number;
  receivable: number;
  payable: number;
  inventoryItems: number;
  inventoryQuantity: number;
  lowStock: number;
};

export type Snapshot = {
  currency: string | null;
  summary: Summary;
  invoices: Invoice[];
  partners: Partner[];
  products: Product[];
  warehouses: Warehouse[];
  stock: StockRow[];
  journal: JournalEntry[];
};

export type NewInvoiceLine = {
  productId: string;
  quantity: number;
  unitPrice: number;
};

export type NewInvoice = {
  kind: InvoiceKind;
  partnerId: string;
  warehouseId: string;
  date: string;
  notes: string;
  lines: NewInvoiceLine[];
};
