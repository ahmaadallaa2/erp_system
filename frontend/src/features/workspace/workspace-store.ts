import { create } from "zustand";
import { persist } from "zustand/middleware";
import { todayIso } from "../../lib/format";
import { useAuthStore } from "../../app/store/auth-store";
import { createLiveInvoice, loadLiveSnapshot, postLiveInvoice } from "./live-source";
import { computeSummary, createSampleInvoice, createSampleSnapshot, postSampleInvoice } from "./sample-source";
import type {
  Invoice,
  JournalEntry,
  NewInvoice,
  Partner,
  PartnerType,
  Product,
  Snapshot,
} from "./types";

export type PaymentRecord = {
  id: string;
  number: string;
  date: string;
  direction: "inbound" | "outbound";
  method: "bank" | "cash";
  accountCode: string;
  accountName: string;
  partnerId: string;
  partnerName: string;
  amount: number;
  status: "draft" | "posted";
  reference: string | null;
  journalEntryId: string | null;
};

export type AiDocRecord = {
  id: string;
  title: string;
  category: string;
  uploadedAt: string;
  pages: number;
  status: "indexed" | "processing";
  excerpt: string;
};

type NewPartnerInput = {
  name: string;
  type: PartnerType;
  city: string;
  email: string;
  phone: string;
  creditLimit: number;
};

type NewProductInput = {
  name: string;
  sku: string;
  salePrice: number;
  costPrice: number;
  initialQty: number;
  warehouseId: string;
  reorderPoint: number;
};

type NewPaymentInput = {
  direction: "inbound" | "outbound";
  method: "bank" | "cash";
  partnerId: string;
  amount: number;
  date: string;
  reference: string;
  postImmediately: boolean;
};

type WorkspaceState = {
  snapshot: Snapshot;
  payments: PaymentRecord[];
  aiDocs: AiDocRecord[];
  dataMode: "sample" | "live" | null;
  isLoading: boolean;
  error: string | null;
  initialized: boolean;
  initialize: () => Promise<void>;
  resetSampleWorkspace: () => void;
  clearWorkspace: () => void;
  createInvoice: (draft: NewInvoice, postImmediately?: boolean) => Promise<Invoice>;
  postInvoice: (invoiceId: string) => Promise<void>;
  cancelInvoice: (invoiceId: string) => void;
  addPartner: (input: NewPartnerInput) => Partner;
  addProduct: (input: NewProductInput) => Product;
  recordPayment: (input: NewPaymentInput) => PaymentRecord;
  postPayment: (paymentId: string) => void;
  adjustStock: (stockId: string, delta: number) => void;
  addAiDoc: (title: string, category: string, excerpt: string) => AiDocRecord;
};

const INITIAL_PAYMENTS: PaymentRecord[] = [
  {
    id: "pay-1",
    number: "PAY-2026-0041",
    date: todayIso(),
    direction: "inbound",
    method: "bank",
    accountCode: "1120",
    accountName: "الحساب البنكي الجاري CIB",
    partnerId: "c-sinai",
    partnerName: "فنادق ساحل سيناء",
    amount: 28500,
    status: "posted",
    reference: "SWIFT-99418A",
    journalEntryId: "je-pay-1",
  },
  {
    id: "pay-2",
    number: "PAY-2026-0042",
    date: todayIso(),
    direction: "outbound",
    method: "bank",
    accountCode: "1120",
    accountName: "الحساب البنكي الجاري CIB",
    partnerId: "s-grain",
    partnerName: "شركة الإسكندرية للحبوب",
    amount: 45000,
    status: "posted",
    reference: "ACH-78102",
    journalEntryId: "je-pay-2",
  },
  {
    id: "pay-3",
    number: "PAY-2026-0043",
    date: todayIso(),
    direction: "inbound",
    method: "cash",
    accountCode: "1110",
    accountName: "خزينة النقدية الرئيسية",
    partnerId: "c-delta",
    partnerName: "دلتا هايبر ماركت",
    amount: 14200,
    status: "draft",
    reference: "RCPT-4409",
    journalEntryId: null,
  },
];

const INITIAL_AI_DOCS: AiDocRecord[] = [
  {
    id: "doc-1",
    title: "شركة الإسكندرية للحبوب — اتفاقية التوريد والخصومات 2026.pdf",
    category: "عقد مورد",
    uploadedAt: todayIso(),
    pages: 14,
    status: "indexed",
    excerpt:
      "البند 4.2: يستحق الحجم السنوي الذي يتجاوز 2,500 وحدة من أرز بسمتي 5 كجم خصم تسوية بأثر رجعي بنسبة 4.5% يُقيد لحساب 2100 (الذمم الدائنة). مهلة التوريد لمستودع 6 أكتوبر 48 ساعة.",
  },
  {
    id: "doc-2",
    title: "دلتا هايبر ماركت — التسهيل الائتماني وشروط التجارة.pdf",
    category: "اتفاقية عميل",
    uploadedAt: todayIso(),
    pages: 8,
    status: "indexed",
    excerpt:
      "الحد الائتماني المتجدد المعتمد: 250,000 ج.م عبر فرعي طنطا والإسكندرية. شروط السداد خلال 30 يوماً عبر تحويل بنكي لحساب CIB (1120).",
  },
  {
    id: "doc-3",
    title: "بيان التخليص الجمركي بميناء السويس #9041.pdf",
    category: "استيراد وجمارك",
    uploadedAt: todayIso(),
    pages: 5,
    status: "indexed",
    excerpt:
      "تم فحص والإفراج عن شحنة 60 وحدة من حبوب قهوة أرابيكا 1 كجم (BEV-0310) من شركة البحر الأحمر للبن تمهيداً لإيداعها بمستودع 6 أكتوبر.",
  },
];

function emptySnapshot(): Snapshot {
  return {
    currency: "EGP",
    summary: {
      sales: 0,
      purchases: 0,
      receivable: 0,
      payable: 0,
      inventoryItems: 0,
      inventoryQuantity: 0,
      lowStock: 0,
    },
    invoices: [],
    partners: [],
    products: [],
    warehouses: [],
    stock: [],
    journal: [],
  };
}

function buildInitialSampleSnapshot(): Snapshot {
  const snap = createSampleSnapshot();
  const openingAndPaymentJournals: JournalEntry[] = [
    {
      id: "je-pay-1",
      number: "JE-2026-0216",
      date: todayIso(),
      reference: "PAY-2026-0041",
      description: "Customer receipt from Sinai Coast Hotels",
      invoiceId: null,
      totalDebit: 28500,
      totalCredit: 28500,
      lines: [
        {
          id: "jl-pay-1a",
          accountCode: "1120",
          accountName: "CIB Corporate Current Account",
          partnerName: null,
          debit: 28500,
          credit: 0,
        },
        {
          id: "jl-pay-1b",
          accountCode: "1200",
          accountName: "Accounts receivable",
          partnerName: "Sinai Coast Hotels",
          debit: 0,
          credit: 28500,
        },
      ],
    },
    {
      id: "je-pay-2",
      number: "JE-2026-0217",
      date: todayIso(),
      reference: "PAY-2026-0042",
      description: "Supplier settlement to Alexandria Grain Co.",
      invoiceId: null,
      totalDebit: 45000,
      totalCredit: 45000,
      lines: [
        {
          id: "jl-pay-2a",
          accountCode: "2100",
          accountName: "Accounts payable",
          partnerName: "Alexandria Grain Co.",
          debit: 45000,
          credit: 0,
        },
        {
          id: "jl-pay-2b",
          accountCode: "1120",
          accountName: "CIB Corporate Current Account",
          partnerName: null,
          debit: 0,
          credit: 45000,
        },
      ],
    },
    {
      id: "je-open-inv",
      number: "JE-2026-0209",
      date: "2026-11-01",
      reference: "OPEN-2026-Q4",
      description: "Opening warehouse inventory & treasury reserve balance",
      invoiceId: null,
      totalDebit: 360000,
      totalCredit: 360000,
      lines: [
        {
          id: "jl-open-1",
          accountCode: "1300",
          accountName: "Inventory",
          partnerName: null,
          debit: 260000,
          credit: 0,
        },
        {
          id: "jl-open-2",
          accountCode: "1120",
          accountName: "CIB Corporate Current Account",
          partnerName: null,
          debit: 100000,
          credit: 0,
        },
        {
          id: "jl-open-3",
          accountCode: "3100",
          accountName: "Paid-in capital & reserves",
          partnerName: null,
          debit: 0,
          credit: 360000,
        },
      ],
    },
  ];
  return {
    ...snap,
    journal: [...openingAndPaymentJournals, ...snap.journal],
  };
}

const LIVE_SAMPLE_ONLY_ERROR =
  "This action is demo-only. Live API wiring is not available yet — switch to the labeled demo workspace.";

function assertSampleMode(): void {
  if (useAuthStore.getState().mode === "live") {
    throw new Error(LIVE_SAMPLE_ONLY_ERROR);
  }
}

function liveApiError(err: unknown, fallback: string): Error {
  if (err instanceof Error && err.message) return err;
  return new Error(fallback);
}

export const useWorkspaceStore = create<WorkspaceState>()(
  persist(
    (set, get) => ({
      snapshot: emptySnapshot(),
      payments: [],
      aiDocs: [],
      dataMode: null,
      isLoading: false,
      error: null,
      initialized: false,

      initialize: async () => {
        const mode = useAuthStore.getState().mode;

        if (mode === "live") {
          set({
            isLoading: true,
            error: null,
            // Never carry sample payments / AI docs into a live session
            payments: [],
            aiDocs: [],
            dataMode: "live",
            snapshot: emptySnapshot(),
          });
          try {
            const liveSnap = await loadLiveSnapshot();
            set({
              snapshot: liveSnap,
              payments: [],
              aiDocs: [],
              isLoading: false,
              initialized: true,
              error: null,
              dataMode: "live",
            });
          } catch (err) {
            set({
              snapshot: emptySnapshot(),
              payments: [],
              aiDocs: [],
              isLoading: false,
              initialized: true,
              dataMode: "live",
              error:
                err instanceof Error
                  ? err.message
                  : "Failed to load live workspace data from the API.",
            });
          }
          return;
        }

        if (mode === "sample") {
          const current = get();
          if (current.dataMode === "sample" && current.initialized && current.snapshot.invoices.length > 0) {
            set({ error: null, isLoading: false });
            return;
          }
          set({
            snapshot: buildInitialSampleSnapshot(),
            payments: INITIAL_PAYMENTS,
            aiDocs: INITIAL_AI_DOCS,
            error: null,
            initialized: true,
            isLoading: false,
            dataMode: "sample",
          });
          return;
        }

        set({
          snapshot: emptySnapshot(),
          payments: [],
          aiDocs: [],
          initialized: false,
          dataMode: null,
          isLoading: false,
          error: null,
        });
      },

      resetSampleWorkspace: () => {
        if (useAuthStore.getState().mode === "live") {
          set({
            error: "Reset demo data is only available in the labeled demo workspace.",
          });
          return;
        }
        set({
          snapshot: buildInitialSampleSnapshot(),
          payments: INITIAL_PAYMENTS,
          aiDocs: INITIAL_AI_DOCS,
          error: null,
          initialized: true,
          dataMode: "sample",
        });
      },

      clearWorkspace: () => {
        set({
          snapshot: emptySnapshot(),
          payments: [],
          aiDocs: [],
          error: null,
          initialized: false,
          dataMode: null,
          isLoading: false,
        });
      },

      createInvoice: async (draft, postImmediately = false) => {
        const auth = useAuthStore.getState();
        if (auth.mode === "live") {
          try {
            const branchId = auth.authContext?.branch?.id ?? auth.user?.branch_id ?? null;
            const createdId = await createLiveInvoice(draft, branchId);
            let liveSnap = await loadLiveSnapshot();
            const created = liveSnap.invoices.find((inv) => inv.id === createdId);
            if (postImmediately && created) {
              await postLiveInvoice(created);
              liveSnap = await loadLiveSnapshot();
            }
            set({ snapshot: liveSnap, error: null, payments: [], aiDocs: [], dataMode: "live" });
            const finalInv = liveSnap.invoices.find((inv) => inv.id === createdId) ?? liveSnap.invoices[0];
            if (!finalInv) {
              throw new Error("Invoice was created but could not be reloaded from the API.");
            }
            return finalInv;
          } catch (err) {
            const error = liveApiError(err, "Failed to create invoice on the live API.");
            set({ error: error.message });
            throw error;
          }
        }

        const { snapshot: nextSnap, invoice } = createSampleInvoice(get().snapshot, draft);
        const finalSnap = postImmediately ? postSampleInvoice(nextSnap, invoice.id) : nextSnap;
        set({ snapshot: finalSnap, dataMode: "sample" });
        return finalSnap.invoices.find((item) => item.id === invoice.id) ?? invoice;
      },

      postInvoice: async (invoiceId) => {
        const auth = useAuthStore.getState();
        const target = get().snapshot.invoices.find((inv) => inv.id === invoiceId);
        if (!target || target.status !== "draft") return;

        if (auth.mode === "live") {
          try {
            await postLiveInvoice(target);
            const liveSnap = await loadLiveSnapshot();
            set({ snapshot: liveSnap, error: null, payments: [], aiDocs: [], dataMode: "live" });
            return;
          } catch (err) {
            const error = liveApiError(err, "Failed to post invoice on the live API.");
            set({ error: error.message });
            throw error;
          }
        }

        const nextSnap = postSampleInvoice(get().snapshot, invoiceId);
        set({ snapshot: nextSnap, dataMode: "sample" });
      },

      cancelInvoice: (invoiceId) => {
        assertSampleMode();
        const snap = get().snapshot;
        const invoices = snap.invoices.map((inv) =>
          inv.id === invoiceId && inv.status === "draft"
            ? { ...inv, status: "cancelled" as const }
            : inv
        );
        set({
          snapshot: {
            ...snap,
            invoices,
            summary: computeSummary({ invoices, partners: snap.partners, stock: snap.stock }),
          },
        });
      },

      addPartner: (input) => {
        assertSampleMode();
        const snap = get().snapshot;
        const prefix = input.type === "customer" ? "C" : "S";
        const count = snap.partners.filter((p) => p.type === input.type).length + 1001;
        const partner: Partner = {
          id: `pt-${Date.now().toString(36)}`,
          code: `${prefix}-${count}`,
          name: input.name.trim(),
          type: input.type,
          city: input.city.trim() || "Cairo",
          email: input.email.trim() || null,
          phone: input.phone.trim() || null,
          balance: 0,
          creditLimit: input.type === "customer" ? input.creditLimit : 0,
        };
        const partners = [partner, ...snap.partners];
        set({
          snapshot: {
            ...snap,
            partners,
            summary: computeSummary({ invoices: snap.invoices, partners, stock: snap.stock }),
          },
        });
        return partner;
      },

      addProduct: (input) => {
        assertSampleMode();
        const snap = get().snapshot;
        const product: Product = {
          id: `prd-${Date.now().toString(36)}`,
          name: input.name.trim(),
          sku: input.sku.trim().toUpperCase(),
          salePrice: input.salePrice,
          costPrice: input.costPrice,
        };
        const warehouse =
          snap.warehouses.find((w) => w.id === input.warehouseId) ?? snap.warehouses[0];
        const stockRow = {
          id: `st-${product.id}-${warehouse?.id ?? "w-main"}`,
          productId: product.id,
          productName: product.name,
          sku: product.sku,
          warehouseName: warehouse?.name ?? "6th of October warehouse",
          quantity: input.initialQty,
          available: input.initialQty,
          reorderPoint: input.reorderPoint,
        };
        const products = [product, ...snap.products];
        const stock = [stockRow, ...snap.stock];
        set({
          snapshot: {
            ...snap,
            products,
            stock,
            summary: computeSummary({ invoices: snap.invoices, partners: snap.partners, stock }),
          },
        });
        return product;
      },

      recordPayment: (input) => {
        assertSampleMode();
        const snap = get().snapshot;
        const partner = snap.partners.find((p) => p.id === input.partnerId);
        const seq = get().payments.length + 41;
        const number = `PAY-2026-${String(seq).padStart(4, "0")}`;
        const accountCode = input.method === "bank" ? "1120" : "1110";
        const accountName =
          input.method === "bank"
            ? "CIB Corporate Current Account"
            : "Main Treasury Cash Vault";

        const payment: PaymentRecord = {
          id: `pay-${Date.now().toString(36)}`,
          number,
          date: input.date || todayIso(),
          direction: input.direction,
          method: input.method,
          accountCode,
          accountName,
          partnerId: partner?.id ?? input.partnerId,
          partnerName: partner?.name ?? "Partner",
          amount: input.amount,
          status: "draft",
          reference: input.reference.trim() || null,
          journalEntryId: null,
        };

        set({ payments: [payment, ...get().payments] });
        if (input.postImmediately) {
          get().postPayment(payment.id);
        }
        return get().payments.find((p) => p.id === payment.id) ?? payment;
      },

      postPayment: (paymentId) => {
        assertSampleMode();
        const payment = get().payments.find((p) => p.id === paymentId);
        if (!payment || payment.status === "posted") return;

        const snap = get().snapshot;
        const jeId = `je-${Date.now().toString(36)}`;
        const jeNumber = `JE-2026-${String(215 + snap.journal.length).padStart(4, "0")}`;

        const entry: JournalEntry =
          payment.direction === "inbound"
            ? {
                id: jeId,
                number: jeNumber,
                date: payment.date,
                reference: payment.number,
                description: `Customer receipt from ${payment.partnerName}`,
                invoiceId: null,
                totalDebit: payment.amount,
                totalCredit: payment.amount,
                lines: [
                  {
                    id: `${jeId}-1`,
                    accountCode: payment.accountCode,
                    accountName: payment.accountName,
                    partnerName: null,
                    debit: payment.amount,
                    credit: 0,
                  },
                  {
                    id: `${jeId}-2`,
                    accountCode: "1200",
                    accountName: "Accounts receivable",
                    partnerName: payment.partnerName,
                    debit: 0,
                    credit: payment.amount,
                  },
                ],
              }
            : {
                id: jeId,
                number: jeNumber,
                date: payment.date,
                reference: payment.number,
                description: `Supplier payment to ${payment.partnerName}`,
                invoiceId: null,
                totalDebit: payment.amount,
                totalCredit: payment.amount,
                lines: [
                  {
                    id: `${jeId}-1`,
                    accountCode: "2100",
                    accountName: "Accounts payable",
                    partnerName: payment.partnerName,
                    debit: payment.amount,
                    credit: 0,
                  },
                  {
                    id: `${jeId}-2`,
                    accountCode: payment.accountCode,
                    accountName: payment.accountName,
                    partnerName: null,
                    debit: 0,
                    credit: payment.amount,
                  },
                ],
              };

        const partners = snap.partners.map((p) =>
          p.id === payment.partnerId
            ? { ...p, balance: Math.max(0, Math.round((p.balance - payment.amount) * 100) / 100) }
            : p
        );

        const payments = get().payments.map((p) =>
          p.id === paymentId
            ? { ...p, status: "posted" as const, journalEntryId: jeId }
            : p
        );

        set({
          payments,
          snapshot: {
            ...snap,
            partners,
            journal: [entry, ...snap.journal],
            summary: computeSummary({ invoices: snap.invoices, partners, stock: snap.stock }),
          },
        });
      },

      adjustStock: (stockId, delta) => {
        assertSampleMode();
        const snap = get().snapshot;
        const stock = snap.stock.map((row) => {
          if (row.id !== stockId) return row;
          const nextQty = Math.max(0, row.quantity + delta);
          return {
            ...row,
            quantity: nextQty,
            available: nextQty,
          };
        });
        set({
          snapshot: {
            ...snap,
            stock,
            summary: computeSummary({ invoices: snap.invoices, partners: snap.partners, stock }),
          },
        });
      },

      addAiDoc: (title, category, excerpt) => {
        assertSampleMode();
        const doc: AiDocRecord = {
          id: `doc-${Date.now().toString(36)}`,
          title: title.trim(),
          category,
          uploadedAt: todayIso(),
          pages: Math.max(1, Math.min(24, Math.ceil(excerpt.length / 120))),
          status: "indexed",
          excerpt: excerpt.trim(),
        };
        set({ aiDocs: [doc, ...get().aiDocs] });
        return doc;
      },
    }),
    {
      // Bump key so stale mixed sample+live snapshots from the prototype are discarded.
      name: "wethaq-workspace-v2",
      partialize: (state) =>
        state.dataMode === "sample"
          ? {
              snapshot: state.snapshot,
              payments: state.payments,
              aiDocs: state.aiDocs,
              dataMode: state.dataMode,
              initialized: state.initialized,
            }
          : {
              // Live sessions are always reloaded from the API — do not persist them.
              dataMode: state.dataMode,
            },
    }
  )
);
