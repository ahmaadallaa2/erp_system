import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { WethakMark } from "../../../components/brand/WethakLogo";
import { formatDate, formatMoney, formatQuantity } from "../../../lib/format";
import { useLang } from "../../../lib/i18n";
import type { Invoice, JournalEntry } from "../types";
import { CheckIcon, ChevronDownIcon, CloseIcon, SlidersIcon } from "../../../components/ui/Icons";

type InvoiceDetailModalProps = {
  invoice: Invoice;
  journalEntry: JournalEntry | null;
  currency: string | null;
  isLiveMode?: boolean;
  onClose: () => void;
  onPost: (invoiceId: string) => Promise<void>;
  onCancel: (invoiceId: string) => void;
};

export function InvoiceDetailModal({
  invoice,
  journalEntry,
  currency,
  isLiveMode = false,
  onClose,
  onPost,
  onCancel,
}: InvoiceDetailModalProps) {
  const { isAr, t } = useLang();
  const [posting, setPosting] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [showJournal, setShowJournal] = useState(false);

  const cur = currency || "EGP";
  const numAlign = isAr ? "left" : "right";

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const handlePost = async () => {
    setPosting(true);
    try {
      await onPost(invoice.id);
      toast.success(
        t(`تم ترحيل ${invoice.number} إلى دفتر الأستاذ العام.`, `${invoice.number} posted to General Ledger.`)
      );
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t("فشل ترحيل الفاتورة.", "Failed to post invoice.")
      );
    } finally {
      setPosting(false);
    }
  };

  const handleConfirmCancel = () => {
    if (isLiveMode) {
      toast.error(
        t(
          "إلغاء الفاتورة غير مربوط بالواجهة الحية بعد.",
          "Cancelling invoices is not wired to the live API yet."
        )
      );
      setConfirmCancel(false);
      return;
    }
    onCancel(invoice.id);
    toast.success(
      t(`تم إلغاء المستند ${invoice.number}.`, `${invoice.number} marked as cancelled.`)
    );
    setConfirmCancel(false);
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="voucher-detail-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal-panel"
        style={{ display: "flex", flexDirection: "column", overflow: "hidden" }}
      >
        <div
          style={{
            padding: "16px 22px",
            borderBottom: "1px solid var(--wethak-border)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "12px",
            flexShrink: 0,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <WethakMark size={24} />
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <h2 id="voucher-detail-title" className="mono" style={{ fontSize: "18px" }}>
                  {invoice.number}
                </h2>
                <span className={`badge badge--${invoice.status}`}>
                  <span className="badge__dot" aria-hidden="true" />
                  {invoice.status === "posted"
                    ? t("مؤكد", "Ready")
                    : invoice.status === "cancelled"
                    ? t("ملغى", "Cancelled")
                    : t("بانتظار التأكيد", "Pending")}
                </span>
              </div>
              <p style={{ fontSize: "12.5px", color: "var(--wethak-muted)" }}>
                {invoice.kind === "sale"
                  ? t("طلب بيع", "Sales Order")
                  : t("طلب شراء", "Purchase Order")}{" "}
                · {formatDate(invoice.date)}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t("إغلاق", "Close")}
            className="icon-btn"
          >
            <CloseIcon size={16} />
          </button>
        </div>

        <div
          style={{
            padding: "18px 22px",
            display: "flex",
            flexDirection: "column",
            gap: "18px",
            overflowY: "auto",
            flex: 1,
          }}
        >
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
              gap: "12px",
            }}
          >
            <div
              style={{
                padding: "12px 14px",
                borderRadius: "8px",
                background: "var(--wethak-surface)",
                border: "1px solid var(--wethak-border)",
              }}
            >
              <div style={{ fontSize: "11.5px", color: "var(--wethak-muted)" }}>
                {invoice.kind === "sale" ? t("العميل", "Customer") : t("المورد", "Supplier")}
              </div>
              <div style={{ fontSize: "14px", fontWeight: 600, marginTop: "2px" }}>
                {invoice.partnerName}
              </div>
            </div>

            <div
              style={{
                padding: "12px 14px",
                borderRadius: "8px",
                background: "var(--wethak-surface)",
                border: "1px solid var(--wethak-border)",
              }}
            >
              <div style={{ fontSize: "11.5px", color: "var(--wethak-muted)" }}>
                {t("المستودع", "Warehouse / Depot")}
              </div>
              <div style={{ fontSize: "14px", fontWeight: 600, marginTop: "2px" }}>
                {invoice.warehouseName}
              </div>
            </div>

            <div
              style={{
                padding: "12px 14px",
                borderRadius: "8px",
                background: "var(--wethak-emerald-tint)",
                border: "1px solid rgba(11, 110, 79, 0.25)",
              }}
            >
              <div style={{ fontSize: "11.5px", color: "var(--wethak-emerald-dark)" }}>
                {t("إجمالي المبلغ", "Total Amount")}
              </div>
              <div
                className="mono tabular"
                style={{
                  fontSize: "16px",
                  fontWeight: 700,
                  color: "var(--wethak-emerald-dark)",
                  marginTop: "2px",
                }}
              >
                {formatMoney(invoice.total, cur)}
              </div>
            </div>
          </div>

          {invoice.notes && (
            <div
              style={{
                padding: "10px 14px",
                borderRadius: "8px",
                background: "var(--wethak-brass-tint)",
                border: "1px solid rgba(217, 119, 6, 0.28)",
                fontSize: "13px",
                color: "var(--wethak-ink-secondary)",
              }}
            >
              <strong>{t("ملاحظات:", "Memo:")}</strong> {invoice.notes}
            </div>
          )}

          {/* Line Items Table */}
          <div>
            <h3 style={{ fontSize: "14.5px", marginBottom: "8px" }}>
              {t("الأصناف اللي في الفاتورة", "Items in this bill")}
            </h3>
            <div
              style={{
                border: "1px solid var(--wethak-border)",
                borderRadius: "10px",
                overflowX: "auto",
              }}
            >
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t("الصنف", "Product")}</th>
                    <th style={{ textAlign: numAlign }}>{t("الكمية", "Quantity")}</th>
                    <th style={{ textAlign: numAlign }}>{t("سعر الوحدة", "Unit Price")}</th>
                    <th style={{ textAlign: numAlign }}>{t("الإجمالي", "Line Total")}</th>
                  </tr>
                </thead>
                <tbody>
                  {invoice.lines.map((line) => (
                    <tr key={line.id}>
                      <td style={{ fontWeight: 600 }}>{line.productName}</td>
                      <td className="mono tabular" style={{ textAlign: numAlign }}>
                        {formatQuantity(line.quantity)}
                      </td>
                      <td className="mono tabular" style={{ textAlign: numAlign }}>
                        {formatMoney(line.unitPrice, null)}
                      </td>
                      <td
                        className="mono tabular"
                        style={{ textAlign: numAlign, fontWeight: 600 }}
                      >
                        {formatMoney(line.total, cur)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Optional Accountant Details Toggle */}
          {journalEntry ? (
            <div>
              <button
                type="button"
                onClick={() => setShowJournal((v) => !v)}
                className="btn btn--secondary btn--sm"
                style={{ fontSize: "12.5px" }}
              >
                <SlidersIcon size={14} />
                <span>
                  {showJournal
                    ? t("إخفاء التفاصيل المحاسبية", "Hide Accounting Details")
                    : t("التفاصيل المحاسبية (للمتقدمين)", "Accounting Details (Advanced)")}
                </span>
                <ChevronDownIcon
                  size={14}
                  style={{
                    transform: showJournal ? "rotate(180deg)" : "none",
                    transition: "transform 150ms ease",
                  }}
                />
              </button>

              {showJournal && (
                <div
                  style={{
                    marginTop: "10px",
                    padding: "16px",
                    borderRadius: "10px",
                    background: "var(--wethak-obsidian)",
                    color: "#ffffff",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: "10px",
                  fontSize: "12px",
                  color: "#94A3B8",
                  flexWrap: "wrap",
                  gap: "6px",
                }}
              >
                <span className="mono" style={{ color: "#6EE7B7", fontWeight: 700 }}>
                  {t("قيد يومية مثبت", "SEALED JOURNAL ENTRY")} · {journalEntry.number}
                </span>
                <span className="mono tabular">
                  {t("مدين", "Dr")} {formatMoney(journalEntry.totalDebit, cur)} ={" "}
                  {t("دائن", "Cr")} {formatMoney(journalEntry.totalCredit, cur)}
                </span>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "6px", fontSize: "13px" }}>
                {journalEntry.lines.map((jLine) => (
                  <div
                    key={jLine.id}
                    style={{
                      display: "grid",
                      gridTemplateColumns: "56px 1fr 110px 110px",
                      gap: "8px",
                      padding: "6px 8px",
                      borderRadius: "6px",
                      background: "rgba(255, 255, 255, 0.05)",
                    }}
                  >
                    <span className="mono" style={{ color: "#6EE7B7", fontWeight: 600 }}>
                      {jLine.accountCode}
                    </span>
                    <span style={{ color: "#E2E8F0" }}>
                      {jLine.accountName}
                      {jLine.partnerName ? ` · ${jLine.partnerName}` : ""}
                    </span>
                    <span
                      className="mono tabular"
                      style={{ textAlign: numAlign, color: jLine.debit ? "#ffffff" : "#64748B" }}
                    >
                      {jLine.debit ? `${t("مدين", "Dr")} ${formatMoney(jLine.debit, null)}` : "—"}
                    </span>
                    <span
                      className="mono tabular"
                      style={{ textAlign: numAlign, color: jLine.credit ? "#FCD34D" : "#64748B" }}
                    >
                      {jLine.credit ? `${t("دائن", "Cr")} ${formatMoney(jLine.credit, null)}` : "—"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
              )}
            </div>
          ) : (
            <div
              style={{
                padding: "14px",
                borderRadius: "10px",
                background: "var(--wethak-surface)",
                border: "1px dashed var(--wethak-border-strong)",
                fontSize: "13px",
                color: "var(--wethak-muted)",
              }}
            >
              {invoice.status === "draft"
                ? t(
                    "الفاتورة دي لسه متأكدتش. دوس «تأكيد وحفظ الفاتورة» تحت عشان تتحسب في المخزن والفلوس.",
                    "This bill isn't saved yet. Tap 'Confirm & Save' below so it updates your stock and money."
                  )
                : t(
                    "فاتورة ملغاة.",
                    "Cancelled bill."
                  )}
            </div>
          )}
        </div>

        {/* Sticky Actions Footer */}
        {invoice.status === "draft" && (
          <div
            style={{
              padding: "14px 22px",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "12px",
              flexWrap: "wrap",
              background: "var(--wethak-surface)",
              borderTop: "1px solid var(--wethak-border)",
              flexShrink: 0,
            }}
          >
            {confirmCancel ? (
              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                <span style={{ fontSize: "13px", color: "var(--wethak-danger)", fontWeight: 600 }}>
                  {t(`تأكيد إلغاء ${invoice.number}؟`, `Confirm cancelling ${invoice.number}?`)}
                </span>
                <button
                  type="button"
                  onClick={handleConfirmCancel}
                  className="btn btn--sm"
                  style={{ background: "var(--wethak-danger)", color: "#ffffff" }}
                >
                  {t("نعم، إلغاء المستند", "Yes, Cancel Voucher")}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmCancel(false)}
                  className="btn btn--ghost btn--sm"
                >
                  {t("إبقاء المسودة", "Keep Draft")}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmCancel(true)}
                className="btn btn--ghost btn--sm"
                style={{ color: "var(--wethak-danger)" }}
              >
                {t("إلغاء المسودة", "Cancel Draft")}
              </button>
            )}

            <button
              type="button"
              disabled={posting}
              onClick={handlePost}
              className="btn btn--primary"
            >
              <CheckIcon size={15} />
              <span>
                {posting
                  ? t("جارٍ التأكيد…", "Saving…")
                  : t("تأكيد وحفظ", "Confirm & Save")}
              </span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
