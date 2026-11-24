import { getJournalEntry } from "../accounting/api/get-journal-entry";
import { getDashboardSummary } from "../dashboard/api/dashboard-api";
import { listPartners } from "../partners/api/list-partners";
import { listProducts } from "../products/api/list-products";
import { createPurchaseInvoice } from "../purchase-invoices/api/create-purchase-invoice";
import { createPurchaseInvoiceItem } from "../purchase-invoices/api/create-purchase-invoice-item";
import { listPurchaseInvoices } from "../purchase-invoices/api/list-purchase-invoices";
import { postPurchaseInvoice } from "../purchase-invoices/api/post-purchase-invoice";
import { createSalesInvoice } from "../sales-invoices/api/create-sales-invoice";
import { createSalesInvoiceItem } from "../sales-invoices/api/create-sales-invoice-item";
import { listSalesInvoices } from "../sales-invoices/api/list-sales-invoices";
import { postSalesInvoice } from "../sales-invoices/api/post-sales-invoice";
import { listStockBalances } from "../stock-balances/api/list-stock-balances";
import { listWarehouses } from "../warehouses/api/list-warehouses";
import { toNumber } from "../../lib/format";
import type { Invoice, InvoiceStatus, JournalEntry, NewInvoice, Snapshot } from "./types";

/** Journal detail is fetched per entry, so cap the history pulled on load. */
const JOURNAL_FETCH_LIMIT = 25;

function normalizeStatus(status: string): InvoiceStatus {
  const value = status.toLowerCase();
  if (value === "posted") return "posted";
  if (value === "cancelled" || value === "canceled") return "cancelled";
  return "draft";
}

export async function loadLiveSnapshot(): Promise<Snapshot> {
  const [summary, sales, purchases, partners, products, warehouses, stock] = await Promise.all([
    getDashboardSummary(),
    listSalesInvoices(),
    listPurchaseInvoices(),
    listPartners(),
    listProducts(),
    listWarehouses(),
    listStockBalances(),
  ]);

  const partnerName = new Map(partners.map((partner) => [partner.id, partner.name]));
  const warehouseName = new Map(warehouses.map((warehouse) => [warehouse.id, warehouse.name]));
  const productById = new Map(products.map((product) => [product.id, product]));

  const mapLines = (items: Array<{ id: string; product: string; quantity: string; unit_price: string; line_total: string }>) =>
    (items ?? []).map((item) => ({
      id: item.id,
      productId: item.product,
      productName: productById.get(item.product)?.name ?? "Unknown product",
      quantity: toNumber(item.quantity),
      unitPrice: toNumber(item.unit_price),
      total: toNumber(item.line_total),
    }));

  const invoices: Invoice[] = [
    ...sales.map<Invoice>((invoice) => ({
      id: invoice.id,
      kind: "sale",
      number: invoice.invoice_number,
      partnerId: invoice.customer,
      partnerName: partnerName.get(invoice.customer) ?? "Unknown customer",
      warehouseId: invoice.warehouse,
      warehouseName: warehouseName.get(invoice.warehouse) ?? "Unknown warehouse",
      date: invoice.date,
      status: normalizeStatus(invoice.status),
      total: toNumber(invoice.total_amount),
      lines: mapLines(invoice.items),
      journalEntryId: invoice.journal_entry ?? null,
      notes: invoice.notes,
    })),
    ...purchases.map<Invoice>((invoice) => ({
      id: invoice.id,
      kind: "purchase",
      number: invoice.invoice_number,
      partnerId: invoice.supplier,
      partnerName: partnerName.get(invoice.supplier) ?? "Unknown supplier",
      warehouseId: invoice.warehouse,
      warehouseName: warehouseName.get(invoice.warehouse) ?? "Unknown warehouse",
      date: invoice.invoice_date,
      status: normalizeStatus(invoice.status),
      total: toNumber(invoice.total_amount),
      lines: mapLines(invoice.items),
      journalEntryId: invoice.journal_entry ?? null,
      notes: invoice.notes,
    })),
  ].sort((a, b) => b.date.localeCompare(a.date));

  const journalIds = invoices
    .filter((invoice) => invoice.journalEntryId)
    .slice(0, JOURNAL_FETCH_LIMIT)
    .map((invoice) => [invoice.journalEntryId as string, invoice.id] as const);

  const journalResults = await Promise.allSettled(journalIds.map(([id]) => getJournalEntry(id)));
  const journal: JournalEntry[] = journalResults.flatMap((result, index) => {
    if (result.status !== "fulfilled") return [];
    const entry = result.value;
    return [
      {
        id: entry.id,
        number: entry.entry_number,
        date: entry.date,
        reference: entry.reference,
        description: entry.description,
        invoiceId: journalIds[index][1],
        lines: entry.items.map((item) => ({
          id: item.id,
          accountCode: item.account_code,
          accountName: item.account_name,
          partnerName: item.partner_name,
          debit: toNumber(item.debit),
          credit: toNumber(item.credit),
        })),
        totalDebit: toNumber(entry.total_debit),
        totalCredit: toNumber(entry.total_credit),
      },
    ];
  });

  return {
    currency: null,
    summary: {
      sales: toNumber(summary.total_sales),
      purchases: toNumber(summary.total_purchases),
      receivable: toNumber(summary.customers_receivable),
      payable: toNumber(summary.suppliers_payable),
      inventoryItems: summary.inventory_items,
      inventoryQuantity: toNumber(summary.inventory_quantity),
      lowStock: summary.low_stock_products,
    },
    invoices,
    partners: partners.map((partner) => ({
      id: partner.id,
      code: partner.code,
      name: partner.name,
      type: partner.partner_type,
      city: partner.city,
      email: partner.email,
      phone: partner.mobile || partner.phone,
      balance: toNumber(partner.current_balance),
      creditLimit: toNumber(partner.credit_limit),
    })),
    products: products.map((product) => ({
      id: product.id,
      name: product.name,
      sku: product.sku,
      salePrice: toNumber(product.sale_price),
      costPrice: toNumber(product.cost_price),
    })),
    warehouses: warehouses.map((warehouse) => ({ id: warehouse.id, name: warehouse.name })),
    stock: stock.map((row) => {
      const product = productById.get(row.product);
      return {
        id: row.id,
        productId: row.product,
        productName: product?.name ?? "Unknown product",
        sku: product?.sku ?? "",
        warehouseName: warehouseName.get(row.warehouse) ?? "Unknown warehouse",
        quantity: toNumber(row.quantity),
        available: toNumber(row.available_quantity),
        reorderPoint: toNumber(row.reorder_point),
      };
    }),
    journal: journal.sort((a, b) => b.date.localeCompare(a.date)),
  };
}

export async function postLiveInvoice(invoice: Invoice) {
  if (invoice.kind === "sale") {
    await postSalesInvoice(invoice.id);
  } else {
    await postPurchaseInvoice(invoice.id);
  }
}

export async function createLiveInvoice(draft: NewInvoice, branchId: string | null): Promise<string> {
  if (!branchId) {
    throw new Error("Your account has no branch assigned. Ask a company admin to set one before creating invoices.");
  }

  if (draft.kind === "sale") {
    const created = (await createSalesInvoice({
      branch: branchId,
      customer: draft.partnerId,
      warehouse: draft.warehouseId,
      date: draft.date,
      notes: draft.notes || undefined,
    })) as { id: string };
    for (const line of draft.lines) {
      await createSalesInvoiceItem({
        invoice: created.id,
        product: line.productId,
        quantity: String(line.quantity),
        unit_price: String(line.unitPrice),
      });
    }
    return created.id;
  }

  const created = (await createPurchaseInvoice({
    branch: branchId,
    supplier: draft.partnerId,
    warehouse: draft.warehouseId,
    invoice_date: draft.date,
    notes: draft.notes || undefined,
  })) as { id: string };
  for (const line of draft.lines) {
    await createPurchaseInvoiceItem({
      invoice: created.id,
      product: line.productId,
      quantity: String(line.quantity),
      unit_price: String(line.unitPrice),
    });
  }
  return created.id;
}
