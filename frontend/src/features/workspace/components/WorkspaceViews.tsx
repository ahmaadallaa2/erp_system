import { useState } from "react";
import toast from "react-hot-toast";
import { formatDate, formatMoney, formatQuantity, initials, todayIso } from "../../../lib/format";
import { useLang } from "../../../lib/i18n";
import type {
  Invoice,
  InvoiceKind,
  InvoiceStatus,
  JournalEntry,
  Partner,
  PartnerType,
  Snapshot,
} from "../types";
import type { AiDocRecord, PaymentRecord } from "../workspace-store";
import {
  ArrowDownLeftIcon,
  ArrowUpRightIcon,
  BookOpenIcon,
  BoxIcon,
  CheckIcon,
  ChevronDownIcon,
  CloseIcon,
  FileTextIcon,
  MinusIcon,
  PlusIcon,
  ReceiptIcon,
  SendIcon,
  SparklesIcon,
  UsersIcon,
  WalletIcon,
} from "../../../components/ui/Icons";

/* ==========================================================================
   1. ORDERS VIEW (SALES & PURCHASES)
   ========================================================================== */

type InvoicesViewProps = {
  invoices: Invoice[];
  currency: string | null;
  initialKindFilter?: "all" | InvoiceKind;
  searchQuery: string;
  advancedMode?: boolean;
  onSelectInvoice: (invoice: Invoice) => void;
  onPostInvoice: (invoiceId: string) => Promise<void>;
  onOpenCreate: (kind: InvoiceKind) => void;
};

export function InvoicesView({
  invoices,
  currency,
  initialKindFilter = "all",
  searchQuery,
  advancedMode = false,
  onSelectInvoice,
  onPostInvoice,
  onOpenCreate,
}: InvoicesViewProps) {
  const { isAr, t } = useLang();
  const [kindFilter, setKindFilter] = useState<"all" | InvoiceKind>(initialKindFilter);
  const [statusFilter, setStatusFilter] = useState<"all" | InvoiceStatus>("all");
  const [postingId, setPostingId] = useState<string | null>(null);

  const cur = currency || "EGP";
  const numAlign = isAr ? "left" : "right";

  const filtered = invoices.filter((inv) => {
    if (kindFilter !== "all" && inv.kind !== kindFilter) return false;
    if (statusFilter !== "all" && inv.status !== statusFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        inv.number.toLowerCase().includes(q) ||
        inv.partnerName.toLowerCase().includes(q) ||
        inv.warehouseName.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handleQuickConfirm = async (inv: Invoice) => {
    setPostingId(inv.id);
    try {
      await onPostInvoice(inv.id);
      toast.success(
        t(`تم تأكيد وحفظ الطلب ${inv.number}.`, `Order ${inv.number} confirmed and saved.`)
      );
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t("فشل تأكيد الطلب على الخادم.", "Failed to confirm the order on the server.")
      );
    } finally {
      setPostingId(null);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      {/* Clean Filter & Primary Action Toolbar */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "12px",
        }}
      >
        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
          <div className="pill-tabs" role="tablist" aria-label={t("نوع الطلب", "Order type")}>
            {(
              [
                { id: "all", label: t("الكل", "All Orders") },
                { id: "sale", label: t("المبيعات", "Sales") },
                { id: "purchase", label: t("المشتريات", "Purchases") },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={kindFilter === tab.id}
                onClick={() => setKindFilter(tab.id)}
                className={`pill-tab ${kindFilter === tab.id ? "pill-tab--active" : ""}`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="pill-tabs" role="tablist" aria-label={t("الحالة", "Status")}>
            {(
              [
                { id: "all", label: t("كل الحالات", "Any Status") },
                { id: "draft", label: t("معلّق", "Pending") },
                { id: "posted", label: t("مكتمل", "Ready") },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={statusFilter === tab.id}
                onClick={() => setStatusFilter(tab.id)}
                className={`pill-tab ${statusFilter === tab.id ? "pill-tab--active" : ""}`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={() => onOpenCreate("purchase")}
            className="btn btn--secondary btn--sm"
          >
            <PlusIcon size={15} />
            <span>{t("شراء مخزون", "Add Stock / Buy")}</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenCreate("sale")}
            className="btn btn--primary btn--sm"
          >
            <PlusIcon size={15} />
            <span>{t("بيع جديد", "New Sale")}</span>
          </button>
        </div>
      </div>

      {/* Orders Card */}
      <div className="surface-card">
        {filtered.length === 0 ? (
          <div style={{ padding: "48px 24px", textAlign: "center" }}>
            <div style={{ color: "var(--wethak-subtle)", marginBottom: "10px", display: "inline-flex" }}>
              <ReceiptIcon size={28} />
            </div>
            <p style={{ fontSize: "14.5px", fontWeight: 600, color: "var(--wethak-obsidian)", marginBottom: "6px" }}>
              {t("لا توجد طلبات في هذا العرض", "No orders match this view")}
            </p>
            <p style={{ fontSize: "13px", color: "var(--wethak-muted)", marginBottom: "16px" }}>
              {t("ابدأ بإنشاء عملية بيع أو شراء جديدة خلال ثوانٍ.", "Create a new sale or stock purchase in seconds.")}
            </p>
            <button type="button" onClick={() => onOpenCreate("sale")} className="btn btn--primary btn--sm">
              <PlusIcon size={15} />
              <span>{t("إنشاء عملية بيع", "New Sale")}</span>
            </button>
          </div>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t("الجهة", "Customer / Supplier")}</th>
                  <th>{t("النوع", "Type")}</th>
                  {advancedMode && <th>{t("المكان", "Place")}</th>}
                  <th>{t("التاريخ", "Date")}</th>
                  <th>{t("الحالة", "Status")}</th>
                  <th style={{ textAlign: numAlign }}>{t("الإجمالي", "Total")}</th>
                  <th style={{ textAlign: numAlign }}>{t("إجراء", "Action")}</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((inv) => (
                  <tr key={inv.id}>
                    <td>
                      <div style={{ fontWeight: 600, color: "var(--wethak-obsidian)" }}>
                        {inv.partnerName}
                      </div>
                      <div style={{ fontSize: "12px", color: "var(--wethak-muted)", marginTop: "2px" }}>
                        <span className="mono">{inv.number}</span>
                        {" · "}
                        {inv.lines.length} {t("أصناف", "items")}
                      </div>
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          inv.kind === "sale" ? "badge--info" : "badge--neutral"
                        }`}
                      >
                        {inv.kind === "sale" ? t("بيع (دخل)", "Sale") : t("شراء (خارج)", "Purchase")}
                      </span>
                    </td>
                    {advancedMode && (
                      <td style={{ fontSize: "13px", color: "var(--wethak-muted)" }}>
                        {inv.warehouseName}
                      </td>
                    )}
                    <td style={{ fontSize: "13px", color: "var(--wethak-muted)", whiteSpace: "nowrap" }}>
                      {formatDate(inv.date)}
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          inv.status === "posted"
                            ? "badge--ready"
                            : inv.status === "cancelled"
                              ? "badge--danger"
                              : "badge--pending"
                        }`}
                      >
                        <span className="badge__dot" />
                        {inv.status === "posted"
                          ? t("مؤكد", "Ready")
                          : inv.status === "cancelled"
                            ? t("ملغى", "Cancelled")
                            : t("بانتظار التأكيد", "Pending")}
                      </span>
                    </td>
                    <td
                      className="tabular"
                      style={{ textAlign: numAlign, fontWeight: 700, whiteSpace: "nowrap" }}
                    >
                      {formatMoney(inv.total, cur)}
                    </td>
                    <td style={{ textAlign: numAlign, whiteSpace: "nowrap" }}>
                      <div style={{ display: "inline-flex", gap: "6px" }}>
                        {inv.status === "draft" && (
                          <button
                            type="button"
                            disabled={postingId === inv.id}
                            onClick={() => handleQuickConfirm(inv)}
                            className="btn btn--primary btn--sm"
                          >
                            <CheckIcon size={14} />
                            <span>{postingId === inv.id ? t("جارٍ…", "Saving…") : t("تأكيد", "Confirm")}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onSelectInvoice(inv)}
                          className="btn btn--secondary btn--sm"
                        >
                          {t("عرض", "View")}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

/* ==========================================================================
   2. MONEY BOOK VIEW (CLEAN LEDGER WITH PROGRESSIVE DISCLOSURE)
   ========================================================================== */

type LedgerViewProps = {
  journal: JournalEntry[];
  currency: string | null;
  searchQuery: string;
  advancedMode?: boolean;
};

export function LedgerView({ journal, currency, searchQuery, advancedMode = false }: LedgerViewProps) {
  const { isAr, t } = useLang();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const cur = currency || "EGP";
  const numAlign = isAr ? "left" : "right";

  const filtered = journal.filter((je) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      je.number.toLowerCase().includes(q) ||
      (je.reference || "").toLowerCase().includes(q) ||
      (je.description || "").toLowerCase().includes(q)
    );
  });

  const totalVolume = filtered.reduce((acc, j) => acc + j.totalDebit, 0);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      <div className="kpi-strip" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
        <div className="kpi-card">
          <div className="kpi-card__label">
            <span>{t("إجمالي الحركات المسجلة", "Recorded Entries")}</span>
            <BookOpenIcon size={16} />
          </div>
          <div className="kpi-card__value">{filtered.length}</div>
          <div className="kpi-card__meta">{t("تُكتب تلقائياً مع كل عملية", "Auto-written on every action")}</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-card__label">
            <span>{t("حجم الحركات", "Total Value Tracked")}</span>
          </div>
          <div className="kpi-card__value">{formatMoney(totalVolume, cur)}</div>
          <div className="kpi-card__meta">
            <span className="badge badge--ready">
              <span className="badge__dot" />
              {t("كل الحسابات متوازنة 100%", "100% balanced")}
            </span>
          </div>
        </div>
      </div>

      <div className="surface-card">
        <div className="surface-card__header">
          <div>
            <h2 style={{ fontSize: "15.5px" }}>{t("سجل دفتر الفلوس", "Money Book Entries")}</h2>
            <p style={{ fontSize: "12.5px", color: "var(--wethak-muted)", marginTop: "2px" }}>
              {t(
                "اضغط على أي سجل لرؤية التفاصيل المحاسبية الكاملة",
                "Click any row to inspect the balanced accounting lines"
              )}
            </p>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div style={{ padding: "36px 20px", textAlign: "center", color: "var(--wethak-muted)", fontSize: "14px" }}>
            {t("لا توجد قيود مطابقة للبحث.", "No money book entries match your search.")}
          </div>
        ) : (
          <div>
            {filtered.map((je) => {
              const isOpen = advancedMode || expandedId === je.id;
              return (
                <div key={je.id} style={{ borderBottom: "1px solid var(--wethak-border)" }}>
                  <button
                    type="button"
                    onClick={() => setExpandedId(expandedId === je.id ? null : je.id)}
                    style={{
                      width: "100%",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "12px",
                      padding: "14px 20px",
                      background: isOpen ? "var(--wethak-surface)" : "#ffffff",
                      border: 0,
                      cursor: "pointer",
                      textAlign: "start",
                      flexWrap: "wrap",
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: "14px", color: "var(--wethak-obsidian)" }}>
                        {je.description || je.reference || je.number}
                      </div>
                      <div style={{ fontSize: "12px", color: "var(--wethak-muted)", marginTop: "2px" }}>
                        <span className="mono">{je.number}</span>
                        {je.reference ? ` · ${je.reference}` : ""}
                        {" · "}
                        {formatDate(je.date)}
                      </div>
                    </div>

                    <div style={{ display: "inline-flex", alignItems: "center", gap: "12px" }}>
                      <span className="tabular" style={{ fontWeight: 700, fontSize: "14px", color: "var(--wethak-obsidian)" }}>
                        {formatMoney(je.totalDebit, cur)}
                      </span>
                      <span className="badge badge--ready">
                        <span className="badge__dot" />
                        {t("متوازن", "Balanced")}
                      </span>
                      <ChevronDownIcon
                        size={15}
                        style={{
                          color: "var(--wethak-muted)",
                          transform: isOpen ? "rotate(180deg)" : "none",
                          transition: "transform 150ms ease",
                        }}
                      />
                    </div>
                  </button>

                  {isOpen && (
                    <div style={{ padding: "0 20px 16px", background: "var(--wethak-surface)" }}>
                      <div style={{ borderRadius: "10px", overflow: "hidden", border: "1px solid var(--wethak-border)", background: "#ffffff" }}>
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th>{t("الحساب", "Account")}</th>
                              <th style={{ textAlign: numAlign }}>{t("مدين", "Debit")}</th>
                              <th style={{ textAlign: numAlign }}>{t("دائن", "Credit")}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {je.lines.map((line) => (
                              <tr key={line.id}>
                                <td>
                                  <span className="mono" style={{ fontSize: "12px", color: "var(--wethak-muted)", marginInlineEnd: "8px" }}>
                                    {line.accountCode}
                                  </span>
                                  <span style={{ fontWeight: 500 }}>{line.accountName}</span>
                                </td>
                                <td className="mono tabular" style={{ textAlign: numAlign }}>
                                  {line.debit ? formatMoney(line.debit, null) : "—"}
                                </td>
                                <td className="mono tabular" style={{ textAlign: numAlign }}>
                                  {line.credit ? formatMoney(line.credit, null) : "—"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

/* ==========================================================================
   3. MONEY IN / MONEY OUT VIEW (PAYMENTS + OPTIONAL MONEY BOOK)
   ========================================================================== */

type PaymentsViewProps = {
  payments: PaymentRecord[];
  partners: Partner[];
  journal?: JournalEntry[];
  searchQuery?: string;
  initialSubTab?: "payments" | "book";
  currency: string | null;
  advancedMode?: boolean;
  isLiveMode?: boolean;
  onRecordPayment: (input: {
    direction: "inbound" | "outbound";
    method: "bank" | "cash";
    partnerId: string;
    amount: number;
    date: string;
    reference: string;
    postImmediately: boolean;
  }) => PaymentRecord;
  onPostPayment: (paymentId: string) => void;
};

export function PaymentsView({
  payments,
  partners,
  journal = [],
  searchQuery = "",
  initialSubTab = "payments",
  currency,
  advancedMode = false,
  isLiveMode = false,
  onRecordPayment,
  onPostPayment,
}: PaymentsViewProps) {
  const { t } = useLang();
  const cur = currency || "EGP";

  const [subTab, setSubTab] = useState<"payments" | "book">(initialSubTab);
  const [showForm, setShowForm] = useState(false);
  const [direction, setDirection] = useState<"inbound" | "outbound">("inbound");
  const [method, setMethod] = useState<"bank" | "cash">("bank");

  const eligiblePartners = partners.filter((p) =>
    direction === "inbound" ? p.type === "customer" : p.type === "supplier"
  );
  const [partnerId, setPartnerId] = useState<string>(eligiblePartners[0]?.id ?? partners[0]?.id ?? "");
  const [amount, setAmount] = useState<string>("5000");
  const [date, setDate] = useState<string>(todayIso());
  const [reference, setReference] = useState<string>("");

  const totalIn = payments
    .filter((p) => p.direction === "inbound" && p.status === "posted")
    .reduce((sum, p) => sum + p.amount, 0);
  const totalOut = payments
    .filter((p) => p.direction === "outbound" && p.status === "posted")
    .reduce((sum, p) => sum + p.amount, 0);
  const pendingCount = payments.filter((p) => p.status === "draft").length;

  const handleDirectionChange = (nextDir: "inbound" | "outbound") => {
    setDirection(nextDir);
    const list = partners.filter((p) =>
      nextDir === "inbound" ? p.type === "customer" : p.type === "supplier"
    );
    if (list[0]) setPartnerId(list[0].id);
  };

  const handleSavePayment = (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Number(amount);
    if (!partnerId || !Number.isFinite(numeric) || numeric <= 0) {
      toast.error(t("يرجى اختيار الجهة وإدخال مبلغ صحيح.", "Please pick a contact and enter a valid amount."));
      return;
    }
    try {
      const created = onRecordPayment({
        direction,
        method,
        partnerId,
        amount: numeric,
        date,
        reference: reference.trim(),
        postImmediately: true,
      });
      toast.success(
        direction === "inbound"
          ? t(`تم تسجيل استلام ${formatMoney(created.amount, cur)}.`, `Recorded ${formatMoney(created.amount, cur)} received.`)
          : t(`تم تسجيل دفع ${formatMoney(created.amount, cur)}.`, `Recorded ${formatMoney(created.amount, cur)} paid.`)
      );
      setReference("");
      setShowForm(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("تعذر تسجيل الدفعة.", "Could not record payment."));
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      {isLiveMode && (
        <div
          role="note"
          style={{
            padding: "12px 14px",
            borderRadius: "12px",
            background: "var(--wethak-surface)",
            border: "1px dashed var(--wethak-border-strong)",
            color: "var(--wethak-muted)",
            fontSize: "13px",
            lineHeight: 1.5,
          }}
        >
          {t(
            "الوضع المباشر: قائمة المدفوعات فارغة عمداً (غير مربوطة بالـ API). دفتر القيود يعكس بيانات الفواتير الحية فقط — بلا صفوف عيّنة.",
            "Live mode: the payments list is intentionally empty (API not wired). The Money Book reflects live invoice journals only — no sample payment rows."
          )}
        </div>
      )}
      {/* Sub-navigation: Payments vs Money Book */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
        <div className="pill-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "payments"}
            onClick={() => setSubTab("payments")}
            className={`pill-tab ${subTab === "payments" ? "pill-tab--active" : ""}`}
          >
            {t("المدفوعات (داخل / خارج)", "Payments (In / Out)")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "book"}
            onClick={() => setSubTab("book")}
            className={`pill-tab ${subTab === "book" ? "pill-tab--active" : ""}`}
          >
            {t("دفتر الفلوس", "Money Book")} ({journal.length})
          </button>
        </div>

        {subTab === "payments" && !isLiveMode && (
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="btn btn--primary btn--sm"
          >
            <PlusIcon size={15} />
            <span>{showForm ? t("إغلاق النموذج", "Close Form") : t("تسجيل دفعة جديدة", "Record Payment")}</span>
          </button>
        )}
      </div>

      {subTab === "book" ? (
        <LedgerView
          journal={journal}
          currency={currency}
          searchQuery={searchQuery}
          advancedMode={advancedMode}
        />
      ) : (
        <>
          {/* 3 Clean Money Metrics */}
          <div className="kpi-strip" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))" }}>
            <div className="kpi-card">
              <div className="kpi-card__label">
                <span>{t("فلوس داخلة (تحصيلات)", "Money In")}</span>
                <ArrowDownLeftIcon size={16} style={{ color: "var(--wethak-emerald)" }} />
              </div>
              <div className="kpi-card__value" style={{ color: "var(--wethak-emerald-dark)" }}>
                {formatMoney(totalIn, cur)}
              </div>
              <div className="kpi-card__meta">{t("مبالغ مستلمة من العملاء", "Received from customers")}</div>
            </div>

            <div className="kpi-card">
              <div className="kpi-card__label">
                <span>{t("فلوس خارجة (مدفوعات)", "Money Out")}</span>
                <ArrowUpRightIcon size={16} style={{ color: "var(--wethak-brass-dark)" }} />
              </div>
              <div className="kpi-card__value">{formatMoney(totalOut, cur)}</div>
              <div className="kpi-card__meta">{t("مبالغ مدفوعة للموردين", "Paid to suppliers")}</div>
            </div>

            <div className="kpi-card">
              <div className="kpi-card__label">
                <span>{t("بانتظار التأكيد", "Pending Confirmation")}</span>
                <WalletIcon size={16} />
              </div>
              <div className="kpi-card__value">{pendingCount}</div>
              <div className="kpi-card__meta">
                {pendingCount > 0
                  ? t("اضغط «تأكيد» لإضافتها للرصيد", "Click Confirm to finalize")
                  : t("كل الدفعات مؤكدة", "All payments finalized")}
              </div>
            </div>
          </div>

          {/* Guided Record Payment Card */}
          {showForm && (
            <form
              onSubmit={handleSavePayment}
              className="surface-card"
              style={{ padding: "20px", display: "flex", flexDirection: "column", gap: "16px", borderColor: "var(--wethak-emerald)" }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <h3 style={{ fontSize: "16px" }}>{t("تسجيل حركة فلوس جديدة", "Record Money In / Out")}</h3>
                <button type="button" onClick={() => setShowForm(false)} className="icon-btn" aria-label={t("إغلاق", "Close")}>
                  <CloseIcon size={16} />
                </button>
              </div>

              <div className="pill-tabs" style={{ alignSelf: "flex-start" }}>
                <button
                  type="button"
                  onClick={() => handleDirectionChange("inbound")}
                  className={`pill-tab ${direction === "inbound" ? "pill-tab--active" : ""}`}
                >
                  {t("عميل دفعلي (فلوس داخلة)", "Money In (From Customer)")}
                </button>
                <button
                  type="button"
                  onClick={() => handleDirectionChange("outbound")}
                  className={`pill-tab ${direction === "outbound" ? "pill-tab--active" : ""}`}
                >
                  {t("دفعت لمورد (فلوس خارجة)", "Money Out (To Supplier)")}
                </button>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "12px" }}>
                <div className="field-group">
                  <label className="field-label">
                    {direction === "inbound" ? t("من أي عميل؟", "From Customer") : t("لأي مورد؟", "To Supplier")}
                  </label>
                  <select
                    value={partnerId}
                    onChange={(e) => setPartnerId(e.target.value)}
                    className="field-select"
                  >
                    {eligiblePartners.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field-group">
                  <label className="field-label">{t("المبلغ", "Amount")} ({cur})</label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="field-input"
                  />
                </div>

                <div className="field-group">
                  <label className="field-label">{t("طريقة الدفع", "Method")}</label>
                  <select
                    value={method}
                    onChange={(e) => setMethod(e.target.value as "bank" | "cash")}
                    className="field-select"
                  >
                    <option value="bank">{t("تحويل بنكي", "Bank Transfer")}</option>
                    <option value="cash">{t("كاش (نقدي)", "Cash")}</option>
                  </select>
                </div>

                <div className="field-group">
                  <label className="field-label">{t("التاريخ", "Date")}</label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="field-input"
                  />
                </div>
              </div>

              {advancedMode && (
                <div className="field-group">
                  <label className="field-label">{t("رقم المرجع البنكي (اختياري)", "Bank / Receipt Reference (Optional)")}</label>
                  <input
                    type="text"
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    placeholder="e.g. SWIFT-49021"
                    className="field-input"
                  />
                </div>
              )}

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
                <button type="button" onClick={() => setShowForm(false)} className="btn btn--secondary btn--sm">
                  {t("إلغاء", "Cancel")}
                </button>
                <button type="submit" className="btn btn--primary btn--sm">
                  <CheckIcon size={15} />
                  <span>{t("حفظ وتأكيد الدفعة", "Save & Confirm Payment")}</span>
                </button>
              </div>
            </form>
          )}

          {/* Clean Payments List */}
          <div className="surface-card">
            <div className="surface-card__header">
              <h2 style={{ fontSize: "15.5px" }}>{t("أحدث المدفوعات", "Recent Payments")}</h2>
              <span style={{ fontSize: "12.5px", color: "var(--wethak-muted)" }}>
                {payments.length} {t("حركات", "records")}
              </span>
            </div>

            {payments.map((pay) => {
              const isInbound = pay.direction === "inbound";
              return (
                <div key={pay.id} className="activity-row">
                  <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
                    <div
                      style={{
                        width: "38px",
                        height: "38px",
                        borderRadius: "10px",
                        display: "grid",
                        placeItems: "center",
                        flexShrink: 0,
                        background: isInbound ? "var(--wethak-emerald-tint)" : "var(--wethak-brass-tint)",
                        color: isInbound ? "var(--wethak-emerald)" : "var(--wethak-brass-dark)",
                      }}
                    >
                      {isInbound ? <ArrowDownLeftIcon size={18} /> : <ArrowUpRightIcon size={18} />}
                    </div>

                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: "14px", color: "var(--wethak-obsidian)" }}>
                        {isInbound
                          ? t(`استلام من ${pay.partnerName}`, `Received from ${pay.partnerName}`)
                          : t(`دفع إلى ${pay.partnerName}`, `Paid to ${pay.partnerName}`)}
                      </div>
                      <div style={{ fontSize: "12.5px", color: "var(--wethak-muted)", marginTop: "2px" }}>
                        {pay.method === "bank" ? t("بنك", "Bank") : t("كاش", "Cash")}
                        {" · "}
                        {formatDate(pay.date)}
                        {advancedMode && (
                          <>
                            {" · "}
                            <span className="mono">{pay.number}</span>
                            {pay.reference ? ` (${pay.reference})` : ""}
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: "inline-flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
                    <span
                      className="tabular"
                      style={{
                        fontWeight: 700,
                        fontSize: "14.5px",
                        color: isInbound ? "var(--wethak-emerald-dark)" : "var(--wethak-obsidian)",
                      }}
                    >
                      {isInbound ? "+" : "-"}
                      {formatMoney(pay.amount, cur)}
                    </span>

                    <span className={`badge ${pay.status === "posted" ? "badge--ready" : "badge--pending"}`}>
                      <span className="badge__dot" />
                      {pay.status === "posted" ? t("مؤكد", "Paid") : t("معلّق", "Pending")}
                    </span>

                    {pay.status === "draft" && (
                      <button
                        type="button"
                        onClick={() => {
                          onPostPayment(pay.id);
                          toast.success(t("تم تأكيد الدفعة.", "Payment confirmed."));
                        }}
                        className="btn btn--primary btn--sm"
                      >
                        <CheckIcon size={14} />
                        <span>{t("تأكيد", "Confirm")}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

/* ==========================================================================
   4. STOCK VIEW (VISUAL BARS + 1-CLICK RESTOCK + PROGRESSIVE DISCLOSURE)
   ========================================================================== */

type InventoryViewProps = {
  snapshot: Snapshot;
  searchQuery: string;
  advancedMode?: boolean;
  isLiveMode?: boolean;
  onAdjustStock: (stockId: string, delta: number) => void;
  onAddProduct: (input: {
    name: string;
    sku: string;
    salePrice: number;
    costPrice: number;
    initialQty: number;
    warehouseId: string;
    reorderPoint: number;
  }) => void;
};

export function InventoryView({
  snapshot,
  searchQuery,
  advancedMode = false,
  isLiveMode = false,
  onAdjustStock,
  onAddProduct,
}: InventoryViewProps) {
  const { t } = useLang();
  const cur = snapshot.currency || "EGP";

  const [filterMode, setFilterMode] = useState<"all" | "low">("all");
  const [warehouseFilter, setWarehouseFilter] = useState<string>("all");
  const [showAddForm, setShowAddForm] = useState(false);

  // Add item form state
  const [name, setName] = useState("");
  const [sku, setSku] = useState("");
  const [salePrice, setSalePrice] = useState("250");
  const [costPrice, setCostPrice] = useState("180");
  const [initialQty, setInitialQty] = useState("50");
  const [reorderPoint, setReorderPoint] = useState("15");
  const [warehouseId, setWarehouseId] = useState(snapshot.warehouses[0]?.id ?? "");

  const filteredStock = snapshot.stock.filter((row) => {
    const isLow = row.quantity <= row.reorderPoint;
    if (filterMode === "low" && !isLow) return false;
    if (warehouseFilter !== "all" && row.warehouseName !== warehouseFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        row.productName.toLowerCase().includes(q) ||
        row.sku.toLowerCase().includes(q) ||
        row.warehouseName.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handleCreateProduct = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error(t("يرجى كتابة اسم الصنف.", "Please enter an item name."));
      return;
    }
    const generatedSku =
      sku.trim() || `ITM-${Math.floor(1000 + Math.random() * 9000)}`;
    try {
      onAddProduct({
        name: name.trim(),
        sku: generatedSku,
        salePrice: Number(salePrice) || 100,
        costPrice: Number(costPrice) || 70,
        initialQty: Number(initialQty) || 0,
        warehouseId: warehouseId || snapshot.warehouses[0]?.id || "w-main",
        reorderPoint: Number(reorderPoint) || 10,
      });
      toast.success(t(`تمت إضافة «${name.trim()}» للمخزون.`, `Added "${name.trim()}" to stock.`));
      setName("");
      setSku("");
      setShowAddForm(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("تعذر إضافة الصنف.", "Could not add item."));
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      {isLiveMode && (
        <div
          role="note"
          style={{
            padding: "12px 14px",
            borderRadius: "12px",
            background: "var(--wethak-surface)",
            border: "1px dashed var(--wethak-border-strong)",
            color: "var(--wethak-muted)",
            fontSize: "13px",
            lineHeight: 1.5,
          }}
        >
          {t(
            "الوضع المباشر: أرصدة المخزون من الـ API. إضافة أصناف أو تعديل الكمية محلياً غير متاح بعد.",
            "Live mode: stock balances come from the API. Local add-item / restock adjustments are not wired yet."
          )}
        </div>
      )}
      {/* Clean Filter + Action Bar */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
          <div className="pill-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={filterMode === "all"}
              onClick={() => setFilterMode("all")}
              className={`pill-tab ${filterMode === "all" ? "pill-tab--active" : ""}`}
            >
              {t("كل المخزون", "All Stock")} ({snapshot.stock.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filterMode === "low"}
              onClick={() => setFilterMode("low")}
              className={`pill-tab ${filterMode === "low" ? "pill-tab--active" : ""}`}
            >
              {t("قرب يخلص", "Needs Restock")} ({snapshot.summary.lowStock})
            </button>
          </div>

          {advancedMode && (
            <select
              value={warehouseFilter}
              onChange={(e) => setWarehouseFilter(e.target.value)}
              className="field-select"
              style={{ width: "auto", padding: "7px 12px", fontSize: "13px" }}
              aria-label={t("تصفية حسب المكان", "Filter by place")}
            >
              <option value="all">{t("كل الأماكن", "All Places")}</option>
              {snapshot.warehouses.map((w) => (
                <option key={w.id} value={w.name}>
                  {w.name}
                </option>
              ))}
            </select>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowAddForm((v) => !v)}
          className="btn btn--primary btn--sm"
          disabled={isLiveMode}
          title={
            isLiveMode
              ? t("غير متاح في الوضع المباشر بعد", "Not available in live mode yet")
              : undefined
          }
        >
          <PlusIcon size={15} />
          <span>{showAddForm ? t("إغلاق", "Close") : t("إضافة صنف جديد", "Add New Item")}</span>
        </button>
      </div>

      {/* Add Item Guided Form */}
      {showAddForm && (
        <form
          onSubmit={handleCreateProduct}
          className="surface-card"
          style={{ padding: "20px", display: "flex", flexDirection: "column", gap: "14px", borderColor: "var(--wethak-emerald)" }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h3 style={{ fontSize: "16px" }}>{t("أضف منتجاً جديداً لمخزونك", "Add a New Item to Stock")}</h3>
            <button type="button" onClick={() => setShowAddForm(false)} className="icon-btn" aria-label={t("إغلاق", "Close")}>
              <CloseIcon size={16} />
            </button>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))", gap: "12px" }}>
            <div className="field-group">
              <label className="field-label">{t("اسم المنتج", "Item Name")}</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("مثال: عسل أبيض 500 جم", "e.g. Organic Honey 500 g")}
                className="field-input"
              />
            </div>

            <div className="field-group">
              <label className="field-label">{t("سعر البيع", "Sale Price")} ({cur})</label>
              <input
                type="number"
                min="1"
                value={salePrice}
                onChange={(e) => setSalePrice(e.target.value)}
                className="field-input"
              />
            </div>

            <div className="field-group">
              <label className="field-label">{t("الكمية الحالية", "Starting Quantity")}</label>
              <input
                type="number"
                min="0"
                value={initialQty}
                onChange={(e) => setInitialQty(e.target.value)}
                className="field-input"
              />
            </div>

            <div className="field-group">
              <label className="field-label">{t("المكان / المخزن", "Place")}</label>
              <select
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                className="field-select"
              >
                {snapshot.warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {advancedMode && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "12px", paddingTop: "6px", borderTop: "1px dashed var(--wethak-border)" }}>
              <div className="field-group">
                <label className="field-label">{t("رمز الصنف (SKU)", "SKU Code")}</label>
                <input
                  type="text"
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  placeholder="AUTO"
                  className="field-input"
                />
              </div>
              <div className="field-group">
                <label className="field-label">{t("سعر التكلفة", "Cost Price")} ({cur})</label>
                <input
                  type="number"
                  min="0"
                  value={costPrice}
                  onChange={(e) => setCostPrice(e.target.value)}
                  className="field-input"
                />
              </div>
              <div className="field-group">
                <label className="field-label">{t("تنبيه عند أقل من", "Low-Stock Alert Level")}</label>
                <input
                  type="number"
                  min="1"
                  value={reorderPoint}
                  onChange={(e) => setReorderPoint(e.target.value)}
                  className="field-input"
                />
              </div>
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
            <button type="button" onClick={() => setShowAddForm(false)} className="btn btn--secondary btn--sm">
              {t("إلغاء", "Cancel")}
            </button>
            <button type="submit" className="btn btn--primary btn--sm">
              <CheckIcon size={15} />
              <span>{t("حفظ الصنف", "Save Item")}</span>
            </button>
          </div>
        </form>
      )}

      {/* Visual Stock Cards List */}
      <div className="surface-card">
        <div className="surface-card__header">
          <div>
            <h2 style={{ fontSize: "15.5px" }}>{t("الأصناف المتوفرة", "Your Stock Items")}</h2>
            <p style={{ fontSize: "12.5px", color: "var(--wethak-muted)", marginTop: "2px" }}>
              {t(
                "استخدم أزرار -1 أو +1 أو +10 لتعديل الكمية فوراً",
                "Use -1, +1, or +10 for instant stock adjustments"
              )}
            </p>
          </div>
        </div>

        {filteredStock.length === 0 ? (
          <div style={{ padding: "40px 20px", textAlign: "center", color: "var(--wethak-muted)" }}>
            <BoxIcon size={26} style={{ marginBottom: "8px" }} />
            <p style={{ fontSize: "14px" }}>{t("لا توجد أصناف مطابقة.", "No stock items found.")}</p>
          </div>
        ) : (
          filteredStock.map((row) => {
            const product = snapshot.products.find((p) => p.id === row.productId);
            const isCritical = row.quantity <= Math.round(row.reorderPoint * 0.65);
            const isLow = row.quantity <= row.reorderPoint;
            const pct = Math.min(100, Math.round((row.quantity / Math.max(1, row.reorderPoint * 2.2)) * 100));
            const barColor = isCritical
              ? "var(--wethak-danger)"
              : isLow
                ? "var(--wethak-brass)"
                : "var(--wethak-emerald)";

            return (
              <div key={row.id} className="activity-row">
                <div style={{ flex: "1 1 260px", minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    <span style={{ fontWeight: 700, fontSize: "14.5px", color: "var(--wethak-obsidian)" }}>
                      {row.productName}
                    </span>
                    <span
                      className={`badge ${
                        isCritical ? "badge--danger" : isLow ? "badge--pending" : "badge--ready"
                      }`}
                    >
                      <span className="badge__dot" />
                      {isCritical
                        ? t("يحتاج طلب فوري", "Needs attention")
                        : isLow
                          ? t("قرب يخلص", "Running low")
                          : t("متوفر", "Ready")}
                    </span>
                  </div>

                  <div style={{ fontSize: "12.5px", color: "var(--wethak-muted)", marginTop: "3px" }}>
                    {row.warehouseName}
                    {product ? ` · ${formatMoney(product.salePrice, cur)}` : ""}
                    {advancedMode && (
                      <>
                        {" · "}
                        <span className="mono">{row.sku}</span>
                        {product ? ` · ${t("التكلفة:", "Cost:")} ${formatMoney(product.costPrice, cur)}` : ""}
                      </>
                    )}
                  </div>

                  <div className="stock-meter" style={{ marginTop: "10px", maxWidth: "340px" }}>
                    <div className="stock-meter__fill" style={{ width: `${pct}%`, background: barColor }} />
                  </div>
                </div>

                <div style={{ display: "inline-flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                  <div style={{ textAlign: "center", minWidth: "74px" }}>
                    <div className="tabular" style={{ fontSize: "17px", fontWeight: 800, color: "var(--wethak-obsidian)" }}>
                      {formatQuantity(row.quantity)}
                    </div>
                    <div style={{ fontSize: "11px", color: "var(--wethak-muted)" }}>
                      {t(`الحد ${row.reorderPoint}`, `min ${row.reorderPoint}`)}
                    </div>
                  </div>

                  <div style={{ display: "inline-flex", gap: "6px" }}>
                    <button
                      type="button"
                      onClick={() => onAdjustStock(row.id, -1)}
                      disabled={row.quantity <= 0}
                      className="btn btn--secondary btn--sm"
                      aria-label={t("إنقاص قطعة", "Decrease by 1")}
                    >
                      <MinusIcon size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onAdjustStock(row.id, 1)}
                      className="btn btn--secondary btn--sm"
                      aria-label={t("زيادة قطعة", "Increase by 1")}
                    >
                      <PlusIcon size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onAdjustStock(row.id, 10);
                        toast.success(t(`تمت إضافة 10 وحدات إلى ${row.productName}`, `Restocked +10 ${row.productName}`));
                      }}
                      className="btn btn--primary btn--sm"
                    >
                      +10
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

/* ==========================================================================
   5. PEOPLE VIEW (CUSTOMERS & SUPPLIERS)
   ========================================================================== */

type PartnersViewProps = {
  partners: Partner[];
  currency: string | null;
  searchQuery: string;
  advancedMode?: boolean;
  isLiveMode?: boolean;
  onAddPartner: (input: {
    name: string;
    type: PartnerType;
    city: string;
    email: string;
    phone: string;
    creditLimit: number;
  }) => Partner;
};

export function PartnersView({
  partners,
  currency,
  searchQuery,
  advancedMode = false,
  isLiveMode = false,
  onAddPartner,
}: PartnersViewProps) {
  const { t } = useLang();
  const cur = currency || "EGP";

  const [typeFilter, setTypeFilter] = useState<"all" | PartnerType>("all");
  const [showAddForm, setShowAddForm] = useState(false);

  const [name, setName] = useState("");
  const [type, setType] = useState<PartnerType>("customer");
  const [city, setCity] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [creditLimit, setCreditLimit] = useState("100000");

  const filtered = partners.filter((p) => {
    if (typeFilter !== "all" && p.type !== typeFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        p.name.toLowerCase().includes(q) ||
        p.code.toLowerCase().includes(q) ||
        (p.city || "").toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handleSavePartner = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error(t("يرجى كتابة الاسم.", "Please enter a name."));
      return;
    }
    try {
      onAddPartner({
        name: name.trim(),
        type,
        city: city.trim(),
        phone: phone.trim(),
        email: email.trim(),
        creditLimit: type === "customer" ? Number(creditLimit) || 0 : 0,
      });
      toast.success(t(`تمت إضافة «${name.trim()}».`, `Added "${name.trim()}".`));
      setName("");
      setCity("");
      setPhone("");
      setEmail("");
      setShowAddForm(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("تعذر إضافة الجهة.", "Could not add contact."));
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      {isLiveMode && (
        <div
          role="note"
          style={{
            padding: "12px 14px",
            borderRadius: "12px",
            background: "var(--wethak-surface)",
            border: "1px dashed var(--wethak-border-strong)",
            color: "var(--wethak-muted)",
            fontSize: "13px",
            lineHeight: 1.5,
          }}
        >
          {t(
            "الوضع المباشر: قائمة العملاء/الموردين من الـ API. الإضافة المحلية غير مربوطة بعد.",
            "Live mode: partner list comes from the API. Local create is not wired yet."
          )}
        </div>
      )}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
        <div className="pill-tabs" role="tablist">
          {(
            [
              { id: "all", label: `${t("الكل", "Everyone")} (${partners.length})` },
              {
                id: "customer",
                label: `${t("العملاء", "Customers")} (${partners.filter((p) => p.type === "customer").length})`,
              },
              {
                id: "supplier",
                label: `${t("الموردون", "Suppliers")} (${partners.filter((p) => p.type === "supplier").length})`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={typeFilter === tab.id}
              onClick={() => setTypeFilter(tab.id)}
              className={`pill-tab ${typeFilter === tab.id ? "pill-tab--active" : ""}`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {!isLiveMode && (
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="btn btn--primary btn--sm"
          >
            <PlusIcon size={15} />
            <span>{showAddForm ? t("إغلاق", "Close") : t("إضافة عميل / مورد", "Add Person")}</span>
          </button>
        )}
      </div>

      {showAddForm && !isLiveMode && (
        <form
          onSubmit={handleSavePartner}
          className="surface-card"
          style={{ padding: "20px", display: "flex", flexDirection: "column", gap: "14px", borderColor: "var(--wethak-emerald)" }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h3 style={{ fontSize: "16px" }}>{t("إضافة جهة تعامل جديدة", "Add a Customer or Supplier")}</h3>
            <button type="button" onClick={() => setShowAddForm(false)} className="icon-btn" aria-label={t("إغلاق", "Close")}>
              <CloseIcon size={16} />
            </button>
          </div>

          <div className="pill-tabs" style={{ alignSelf: "flex-start" }}>
            <button
              type="button"
              onClick={() => setType("customer")}
              className={`pill-tab ${type === "customer" ? "pill-tab--active" : ""}`}
            >
              {t("عميل (يشتري منك)", "Customer (Buys from you)")}
            </button>
            <button
              type="button"
              onClick={() => setType("supplier")}
              className={`pill-tab ${type === "supplier" ? "pill-tab--active" : ""}`}
            >
              {t("مورد (تشتري منه)", "Supplier (You buy from)")}
            </button>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "12px" }}>
            <div className="field-group">
              <label className="field-label">{t("الاسم", "Name")}</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("مثال: متجر الأمل", "e.g. Al-Amal Market")}
                className="field-input"
              />
            </div>
            <div className="field-group">
              <label className="field-label">{t("المدينة", "City")}</label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder={t("القاهرة", "Cairo")}
                className="field-input"
              />
            </div>
            <div className="field-group">
              <label className="field-label">{t("رقم الهاتف", "Phone")}</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+20 10..."
                className="field-input"
              />
            </div>
            {advancedMode && (
              <>
                <div className="field-group">
                  <label className="field-label">{t("البريد الإلكتروني", "Email")}</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="field-input"
                  />
                </div>
                {type === "customer" && (
                  <div className="field-group">
                    <label className="field-label">{t("الحد الائتماني", "Credit Limit")} ({cur})</label>
                    <input
                      type="number"
                      min="0"
                      value={creditLimit}
                      onChange={(e) => setCreditLimit(e.target.value)}
                      className="field-input"
                    />
                  </div>
                )}
              </>
            )}
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
            <button type="button" onClick={() => setShowAddForm(false)} className="btn btn--secondary btn--sm">
              {t("إلغاء", "Cancel")}
            </button>
            <button type="submit" className="btn btn--primary btn--sm">
              <CheckIcon size={15} />
              <span>{t("حفظ", "Save Contact")}</span>
            </button>
          </div>
        </form>
      )}

      <div className="surface-card">
        {filtered.length === 0 ? (
          <div style={{ padding: "40px 20px", textAlign: "center", color: "var(--wethak-muted)" }}>
            <UsersIcon size={26} style={{ marginBottom: "8px" }} />
            <p style={{ fontSize: "14px" }}>{t("لا توجد جهات مطابقة للبحث.", "No contacts found.")}</p>
          </div>
        ) : (
          filtered.map((partner) => {
            const isCustomer = partner.type === "customer";
            const hasBalance = partner.balance > 0;
            return (
              <div key={partner.id} className="activity-row">
                <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
                  <div
                    style={{
                      width: "38px",
                      height: "38px",
                      borderRadius: "10px",
                      background: isCustomer ? "var(--wethak-emerald-tint)" : "var(--wethak-surface-muted)",
                      color: isCustomer ? "var(--wethak-emerald-dark)" : "var(--wethak-obsidian)",
                      display: "grid",
                      placeItems: "center",
                      fontSize: "13px",
                      fontWeight: 700,
                      flexShrink: 0,
                    }}
                  >
                    {initials(partner.name)}
                  </div>

                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                      <span style={{ fontWeight: 700, fontSize: "14.5px", color: "var(--wethak-obsidian)" }}>
                        {partner.name}
                      </span>
                      <span className={`badge ${isCustomer ? "badge--info" : "badge--neutral"}`}>
                        {isCustomer ? t("عميل", "Customer") : t("مورد", "Supplier")}
                      </span>
                    </div>
                    <div style={{ fontSize: "12.5px", color: "var(--wethak-muted)", marginTop: "2px" }}>
                      {partner.city || t("محلي", "Local")}
                      {partner.phone && (
                        <>
                          {" · "}
                          <span dir="ltr" style={{ unicodeBidi: "isolate" }}>{partner.phone}</span>
                        </>
                      )}
                      {advancedMode && (
                        <>
                          {" · "}
                          <span className="mono">{partner.code}</span>
                          {partner.creditLimit > 0
                            ? ` · ${t("حد:", "Limit:")} ${formatMoney(partner.creditLimit, cur)}`
                            : ""}
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div>
                  {!hasBalance ? (
                    <span className="badge badge--ready">
                      <span className="badge__dot" />
                      {t("الحساب خالص", "All settled")}
                    </span>
                  ) : isCustomer ? (
                    <span className="badge badge--pending">
                      <span className="badge__dot" />
                      {t("له عليك؟ لا — عليه لك", "Owes you")} {formatMoney(partner.balance, cur)}
                    </span>
                  ) : (
                    <span className="badge badge--danger">
                      <span className="badge__dot" />
                      {t("عليك له", "You owe")} {formatMoney(partner.balance, cur)}
                    </span>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

/* ==========================================================================
   6. ASK AI ASSISTANT VIEW (CONVERSATIONAL & PLAIN LANGUAGE)
   ========================================================================== */

type AiAssistantViewProps = {
  snapshot: Snapshot;
  aiDocs: AiDocRecord[];
  isLiveMode?: boolean;
  onAddDoc: (title: string, category: string, excerpt: string) => AiDocRecord;
};

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  source?: string;
};

export function AiAssistantView({ snapshot, aiDocs, isLiveMode = false, onAddDoc }: AiAssistantViewProps) {
  const { t } = useLang();
  const cur = snapshot.currency || "EGP";

  const [prompt, setPrompt] = useState("");
  const [showUpload, setShowUpload] = useState(false);
  const [docTitle, setDocTitle] = useState("");
  const [docExcerpt, setDocExcerpt] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      text: t(
        "أهلاً بك! اسألني أي سؤال بسيط عن مبيعاتك أو مخزونك أو عقود الموردين وسأجيبك فوراً.",
        "Hi! Ask me anything in plain words about your sales, low stock, customer balances, or uploaded contracts."
      ),
    },
  ]);

  const answerQuestion = (question: string) => {
    const q = question.toLowerCase();
    const lowItems = snapshot.stock.filter((s) => s.quantity <= s.reorderPoint);
    const topCustomer = [...snapshot.partners]
      .filter((p) => p.type === "customer")
      .sort((a, b) => b.balance - a.balance)[0];

    if (q.includes("stock") || q.includes("low") || q.includes("مخزن") || q.includes("يخلص")) {
      if (lowItems.length === 0) {
        return {
          text: t("ممتاز! كل الأصناف في مخزونك فوق الحد الآمن حالياً.", "Great news — every item in your stock is above its safety limit right now."),
          source: t("المخزون المباشر", "Live Stock"),
        };
      }
      const names = lowItems.map((i) => `${i.productName} (${i.quantity})`).join("، ");
      return {
        text: t(
          `لديك ${lowItems.length} أصناف قاربت على النفاد: ${names}. يمكنك الضغط على +10 في صفحة المخزون لإعادة تعبئتها.`,
          `You have ${lowItems.length} items running low: ${names}. Tap +10 in Stock to restock them instantly.`
        ),
        source: t("المخزون المباشر", "Live Stock"),
      };
    }

    if (q.includes("owe") || q.includes("customer") || q.includes("عميل") || q.includes("فلوس") || q.includes("ديون")) {
      return {
        text: topCustomer
          ? t(
              `إجمالي المستحقات لك عند العملاء ${formatMoney(snapshot.summary.receivable, cur)}. أعلى رصيد مستحق عند «${topCustomer.name}» بقيمة ${formatMoney(topCustomer.balance, cur)}.`,
              `Customers currently owe you ${formatMoney(snapshot.summary.receivable, cur)} in total. Highest balance is ${topCustomer.name} (${formatMoney(topCustomer.balance, cur)}).`
            )
          : t("لا توجد مستحقات معلقة حالياً.", "No unpaid customer balances right now."),
        source: t("أرصدة العملاء", "People Balances"),
      };
    }

    const matchedDoc = aiDocs.find(
      (d) =>
        d.title.toLowerCase().includes(q) ||
        d.excerpt.toLowerCase().includes(q) ||
        q.includes("خصم") ||
        q.includes("discount") ||
        q.includes("عقد") ||
        q.includes("contract") ||
        q.includes("rebate")
    );

    if (matchedDoc) {
      return {
        text: matchedDoc.excerpt,
        source: matchedDoc.title,
      };
    }

    return {
      text: t(
        `ملخصك الحالي: إجمالي المبيعات ${formatMoney(snapshot.summary.sales, cur)}، المشتريات ${formatMoney(snapshot.summary.purchases, cur)}، ويوجد ${lowItems.length} أصناف تحتاج إعادة طلب.`,
        `Current snapshot: Sales total ${formatMoney(snapshot.summary.sales, cur)}, Purchases total ${formatMoney(snapshot.summary.purchases, cur)}, and ${lowItems.length} items need restocking.`
      ),
      source: t("ملخص الأعمال المباشر", "Live Business Snapshot"),
    };
  };

  const handleAsk = (textToAsk: string) => {
    const clean = textToAsk.trim();
    if (!clean) return;
    const reply = answerQuestion(clean);
    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: "user", text: clean },
      { id: `a-${Date.now() + 1}`, role: "assistant", text: reply.text, source: reply.source },
    ]);
    setPrompt("");
  };

  const handleUploadDoc = (e: React.FormEvent) => {
    e.preventDefault();
    if (!docTitle.trim() || !docExcerpt.trim()) {
      toast.error(t("أدخل اسم الملف ومحتواه المختصر.", "Enter a document name and key notes."));
      return;
    }
    try {
      onAddDoc(docTitle.trim(), t("مستند أعمال", "Business Doc"), docExcerpt.trim());
      toast.success(t("تمت إضافة الملف ويمكنك السؤال عنه الآن.", "Document added — you can ask about it now."));
      setDocTitle("");
      setDocExcerpt("");
      setShowUpload(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("تعذر إضافة الملف.", "Could not add document."));
    }
  };

  const quickPrompts = [
    t("إيه الأصناف اللي قربت تخلص في المخزن؟", "Which items are running low?"),
    t("مين أكتر عميل عليه فلوس لينا؟", "Who owes us the most money?"),
    t("هل لنا خصم في عقد المورد؟", "Do we get a supplier discount?"),
    t("ملخص سريع لأرقام النهارده", "Give me a quick business summary"),
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      {isLiveMode && (
        <div
          role="note"
          style={{
            padding: "12px 14px",
            borderRadius: "12px",
            background: "var(--wethak-surface)",
            border: "1px dashed var(--wethak-border-strong)",
            color: "var(--wethak-muted)",
            fontSize: "13px",
            lineHeight: 1.5,
          }}
        >
          {t(
            "الوضع المباشر: مساعد الذكاء الاصطناعي هنا محرك كلمات مفتاحية محلي — رفع المستندات وواجهات AI الحية غير مربوطة بعد. لا توجد مستندات عيّنة في هذه الجلسة.",
            "Live mode: Ask AI here is a local keyword stub — document upload and live AI APIs are not wired. No sample documents are shown in this session."
          )}
        </div>
      )}
      <div className="dashboard-grid">
      {/* Main Conversational Card */}
      <div className="surface-card" style={{ display: "flex", flexDirection: "column", minHeight: "480px" }}>
        <div className="surface-card__header">
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <SparklesIcon size={18} style={{ color: "var(--wethak-emerald)" }} />
            <h2 style={{ fontSize: "15.5px" }}>{t("اسأل وثاق", "Ask Wethaq AI")}</h2>
          </div>
          <span className={`badge ${isLiveMode ? "badge--pending" : "badge--ready"}`}>
            <span className="badge__dot" />
            {isLiveMode ? t("تجريبي محلي", "Local stub") : t("جاهز", "Ready")}
          </span>
        </div>

        <div style={{ padding: "18px 20px", flex: 1, display: "flex", flexDirection: "column", gap: "12px", overflowY: "auto" }}>
          {messages.map((msg) => (
            <div
              key={msg.id}
              style={{
                alignSelf: msg.role === "user" ? "flex-end" : "flex-start",
                maxWidth: "88%",
                padding: "12px 15px",
                borderRadius: "14px",
                background: msg.role === "user" ? "var(--wethak-obsidian)" : "var(--wethak-surface)",
                color: msg.role === "user" ? "#FFFFFF" : "var(--wethak-ink)",
                border: msg.role === "user" ? "none" : "1px solid var(--wethak-border)",
                fontSize: "14px",
                lineHeight: 1.6,
              }}
            >
              <div>{msg.text}</div>
              {msg.source && (
                <div style={{ marginTop: "6px", fontSize: "11.5px", fontWeight: 600, color: "var(--wethak-emerald-dark)" }}>
                  {t("المصدر:", "Source:")} {msg.source}
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Starter Chips */}
        <div style={{ padding: "0 20px 12px", display: "flex", gap: "6px", flexWrap: "wrap" }}>
          {quickPrompts.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => handleAsk(q)}
              className="btn btn--secondary btn--sm"
              style={{ fontSize: "12px" }}
            >
              {q}
            </button>
          ))}
        </div>

        {/* Input Row */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleAsk(prompt);
          }}
          style={{
            padding: "14px 18px",
            borderTop: "1px solid var(--wethak-border)",
            display: "flex",
            gap: "8px",
            background: "var(--wethak-surface)",
          }}
        >
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={t("اكتب سؤالك هنا…", "Ask a plain question…")}
            className="field-input"
          />
          <button type="submit" className="btn btn--primary">
            <SendIcon size={15} />
            <span>{t("إرسال", "Ask")}</span>
          </button>
        </form>
      </div>

      {/* Connected Documents Column */}
      <div className="surface-card">
        <div className="surface-card__header">
          <div>
            <h2 style={{ fontSize: "15.5px" }}>{t("الملفات والعقود", "Your Files")}</h2>
            <p style={{ fontSize: "12px", color: "var(--wethak-muted)", marginTop: "2px" }}>
              {aiDocs.length} {t("ملفات جاهزة للبحث", "indexed files")}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowUpload((v) => !v)}
            className="btn btn--secondary btn--sm"
          >
            <PlusIcon size={14} />
            <span>{t("إضافة ملف", "Add File")}</span>
          </button>
        </div>

        {showUpload && (
          <form
            onSubmit={handleUploadDoc}
            style={{
              padding: "16px 18px",
              borderBottom: "1px solid var(--wethak-border)",
              background: "var(--wethak-surface)",
              display: "flex",
              flexDirection: "column",
              gap: "10px",
            }}
          >
            <input
              type="text"
              value={docTitle}
              onChange={(e) => setDocTitle(e.target.value)}
              placeholder={t("اسم العقد أو الملف (مثال: عقد توريد 2026.pdf)", "Document name (e.g. Supplier Terms 2026.pdf)")}
              className="field-input"
            />
            <textarea
              rows={3}
              value={docExcerpt}
              onChange={(e) => setDocExcerpt(e.target.value)}
              placeholder={t("انسخ أهم بنود الملف هنا ليساعدك الذكاء الاصطناعي فيها…", "Paste the key terms or notes here so AI can answer questions…")}
              className="field-textarea"
            />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
              <button type="button" onClick={() => setShowUpload(false)} className="btn btn--ghost btn--sm">
                {t("إلغاء", "Cancel")}
              </button>
              <button type="submit" className="btn btn--primary btn--sm">
                {t("حفظ الملف", "Save File")}
              </button>
            </div>
          </form>
        )}

        <div>
          {aiDocs.map((doc) => (
            <div key={doc.id} style={{ padding: "14px 18px", borderBottom: "1px solid var(--wethak-border)" }}>
              <div style={{ display: "flex", alignItems: "flex-start", gap: "10px" }}>
                <FileTextIcon size={16} style={{ color: "var(--wethak-emerald)", marginTop: "2px", flexShrink: 0 }} />
                <div style={{ minWidth: 0 }}>
                  <div dir="auto" style={{ fontSize: "13.5px", fontWeight: 600, color: "var(--wethak-obsidian)" }}>
                    {doc.title}
                  </div>
                  <p style={{ fontSize: "12.5px", color: "var(--wethak-muted)", marginTop: "4px", lineHeight: 1.5 }}>
                    {doc.excerpt}
                  </p>
                </div>
              </div>
            </div>
          ))}
          {isLiveMode && aiDocs.length === 0 && (
            <div style={{ padding: "28px 18px", textAlign: "center", color: "var(--wethak-muted)", fontSize: "13px" }}>
              {t("لا مستندات عيّنة في الوضع المباشر.", "No sample documents in live mode.")}
            </div>
          )}
        </div>
      </div>
    </div>
    </div>
  );
}
