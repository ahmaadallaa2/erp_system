import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { formatMoney, todayIso } from "../../../lib/format";
import { useLang } from "../../../lib/i18n";
import type { Invoice, InvoiceKind, NewInvoiceLine, Partner, Product, Warehouse } from "../types";
import { CheckIcon, CloseIcon, ShoppingBagIcon, TruckIcon } from "../../../components/ui/Icons";

type CreateInvoiceModalProps = {
  initialKind?: InvoiceKind;
  partners: Partner[];
  products: Product[];
  warehouses: Warehouse[];
  currency: string | null;
  onClose: () => void;
  onCreate: (
    draft: {
      kind: InvoiceKind;
      partnerId: string;
      warehouseId: string;
      date: string;
      notes: string;
      lines: NewInvoiceLine[];
    },
    postImmediately: boolean
  ) => Promise<Invoice>;
};

export function CreateInvoiceModal({
  initialKind = "sale",
  partners,
  products,
  warehouses,
  currency,
  onClose,
  onCreate,
}: CreateInvoiceModalProps) {
  const { isAr, t } = useLang();
  const [kind, setKind] = useState<InvoiceKind>(initialKind);
  const eligiblePartners = partners.filter((p) =>
    kind === "sale" ? p.type === "customer" : p.type === "supplier"
  );

  const [partnerId, setPartnerId] = useState<string>(eligiblePartners[0]?.id ?? "");
  const [warehouseId, setWarehouseId] = useState<string>(warehouses[0]?.id ?? "");
  const [date, setDate] = useState<string>(todayIso());
  const [notes, setNotes] = useState<string>("");
  const [lines, setLines] = useState<NewInvoiceLine[]>(() => {
    const first = products[0];
    return first
      ? [
          {
            productId: first.id,
            quantity: 10,
            unitPrice: initialKind === "sale" ? first.salePrice : first.costPrice,
          },
        ]
      : [];
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const handleKindChange = (nextKind: InvoiceKind) => {
    setKind(nextKind);
    const nextPartners = partners.filter((p) =>
      nextKind === "sale" ? p.type === "customer" : p.type === "supplier"
    );
    setPartnerId(nextPartners[0]?.id ?? "");
    setLines((prev) =>
      prev.map((line) => {
        const prod = products.find((p) => p.id === line.productId);
        if (!prod) return line;
        return {
          ...line,
          unitPrice: nextKind === "sale" ? prod.salePrice : prod.costPrice,
        };
      })
    );
  };

  const handleAddLine = () => {
    const fallback = products[0];
    if (!fallback) return;
    setLines((prev) => [
      ...prev,
      {
        productId: fallback.id,
        quantity: 5,
        unitPrice: kind === "sale" ? fallback.salePrice : fallback.costPrice,
      },
    ]);
  };

  const handleRemoveLine = (index: number) => {
    if (lines.length <= 1) return;
    setLines((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleLineProductChange = (index: number, nextProductId: string) => {
    const prod = products.find((p) => p.id === nextProductId);
    setLines((prev) =>
      prev.map((line, idx) =>
        idx === index
          ? {
              ...line,
              productId: nextProductId,
              unitPrice: prod
                ? kind === "sale"
                  ? prod.salePrice
                  : prod.costPrice
                : line.unitPrice,
            }
          : line
      )
    );
  };

  const handleLineNumberChange = (
    index: number,
    field: "quantity" | "unitPrice",
    raw: string
  ) => {
    const num = Math.max(0, Number.parseFloat(raw) || 0);
    setLines((prev) =>
      prev.map((line, idx) => (idx === index ? { ...line, [field]: num } : line))
    );
  };

  const totalAmount = lines.reduce(
    (sum, line) => sum + line.quantity * line.unitPrice,
    0
  );

  const handleSave = async (postImmediately: boolean) => {
    if (!partnerId || !warehouseId) {
      setError(t("يرجى اختيار الطرف التجاري والمستودع.", "Select both a trading partner and a warehouse."));
      return;
    }
    if (lines.length === 0 || lines.some((l) => l.quantity <= 0 || l.unitPrice <= 0)) {
      setError(
        t(
          "يجب أن تحتوي كل البنود على كمية وسعر وحدة أكبر من الصفر.",
          "Every line item must have a quantity and unit price greater than zero."
        )
      );
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const created = await onCreate(
        {
          kind,
          partnerId,
          warehouseId,
          date,
          notes,
          lines,
        },
        postImmediately
      );
      toast.success(
        postImmediately
          ? t(`تم ترحيل ${created.number} إلى دفتر الأستاذ العام.`, `${created.number} posted to General Ledger.`)
          : t(`تم حفظ ${created.number} كمسودة.`, `${created.number} saved as draft.`)
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("تعذر حفظ المستند.", "Could not save voucher."));
    } finally {
      setSubmitting(false);
    }
  };

  const numAlign = isAr ? "left" : "right";

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-voucher-title"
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
            flexShrink: 0,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <div
              style={{
                width: "38px",
                height: "38px",
                borderRadius: "10px",
                display: "grid",
                placeItems: "center",
                background: kind === "sale" ? "var(--wethak-emerald-tint)" : "var(--wethak-brass-tint)",
                color: kind === "sale" ? "var(--wethak-emerald)" : "var(--wethak-brass-dark)",
              }}
            >
              {kind === "sale" ? <ShoppingBagIcon size={18} /> : <TruckIcon size={18} />}
            </div>
            <div>
              <h2 id="create-voucher-title" style={{ fontSize: "18px" }}>
                {kind === "sale"
                  ? t("عملية بيع جديدة", "New Sale")
                  : t("إضافة مخزون / شراء جديد", "Add Stock / New Purchase")}
              </h2>
              <p style={{ fontSize: "12.5px", color: "var(--wethak-muted)" }}>
                {t(
                  "اختر الجهة والأصناف، وسيتحدث المخزون والحساب تلقائياً.",
                  "Pick who, pick what, and stock & money update automatically."
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("إغلاق النافذة", "Close modal")}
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
            gap: "16px",
            overflowY: "auto",
            flex: 1,
          }}
        >
          <div className="pill-tabs" role="tablist" aria-label={t("النوع", "Type")}>
            <button
              type="button"
              role="tab"
              aria-selected={kind === "sale"}
              onClick={() => handleKindChange("sale")}
              className={`pill-tab ${kind === "sale" ? "pill-tab--active" : ""}`}
            >
              {t("بيع لعميل (فلوس داخلة)", "Sale to Customer")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={kind === "purchase"}
              onClick={() => handleKindChange("purchase")}
              className={`pill-tab ${kind === "purchase" ? "pill-tab--active" : ""}`}
            >
              {t("شراء من مورد (إضافة مخزون)", "Purchase from Supplier")}
            </button>
          </div>

          {error && (
            <div
              role="alert"
              aria-live="polite"
              style={{
                padding: "10px 12px",
                borderRadius: "8px",
                background: "var(--wethak-danger-light)",
                color: "#991B1B",
                fontSize: "13px",
                fontWeight: 500,
              }}
            >
              {error}
            </div>
          )}

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))",
              gap: "12px",
            }}
          >
            <div className="field-group">
              <label htmlFor="voucher-partner" className="field-label">
                <span>{kind === "sale" ? t("1. بعت لمين؟", "1. Sold to who?") : t("1. اشتريت من مين؟", "1. Bought from who?")}</span>
              </label>
              <select
                id="voucher-partner"
                name="partnerId"
                value={partnerId}
                onChange={(e) => setPartnerId(e.target.value)}
                className="field-select"
              >
                {eligiblePartners.map((partner) => (
                  <option key={partner.id} value={partner.id}>
                    {partner.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="field-group">
              <label htmlFor="voucher-warehouse" className="field-label">
                <span>{t("2. أي مخزن / فرع؟", "2. Which place?")}</span>
              </label>
              <select
                id="voucher-warehouse"
                name="warehouseId"
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                className="field-select"
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="field-group">
              <label htmlFor="voucher-date" className="field-label">
                <span>{t("3. التاريخ", "3. Date")}</span>
              </label>
              <input
                id="voucher-date"
                name="date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="field-input"
              />
            </div>
          </div>

          {/* Line Items */}
          <div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "8px",
              }}
            >
              <span style={{ fontSize: "13.5px", fontWeight: 700, color: "var(--wethak-obsidian)" }}>
                {t("4. إيه الأصناف؟", "4. What items?")}
              </span>
              <button
                type="button"
                onClick={handleAddLine}
                className="btn btn--secondary btn--sm"
              >
                {t("+ صنف تاني", "+ Add Another Item")}
              </button>
            </div>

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
                    <th style={{ width: "95px" }}>{t("الكمية", "Qty")}</th>
                    <th style={{ width: "120px" }}>{t("سعر الوحدة", "Unit Price")}</th>
                    <th style={{ textAlign: numAlign, width: "120px" }}>{t("الإجمالي", "Line Total")}</th>
                    <th style={{ width: "40px" }} />
                  </tr>
                </thead>
                <tbody>
                  {lines.map((line, index) => (
                    <tr key={index}>
                      <td>
                        <select
                          aria-label={t(`صنف البند ${index + 1}`, `Line ${index + 1} product`)}
                          value={line.productId}
                          onChange={(e) => handleLineProductChange(index, e.target.value)}
                          className="field-select"
                          style={{ padding: "7px 10px", fontSize: "13px" }}
                        >
                          {products.map((prod) => (
                            <option key={prod.id} value={prod.id}>
                              {prod.name} ({prod.sku})
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <input
                          aria-label={t(`كمية البند ${index + 1}`, `Line ${index + 1} quantity`)}
                          type="number"
                          min="1"
                          step="1"
                          value={line.quantity}
                          onChange={(e) =>
                            handleLineNumberChange(index, "quantity", e.target.value)
                          }
                          className="field-input mono tabular"
                          style={{ padding: "7px 10px", fontSize: "13px" }}
                        />
                      </td>
                      <td>
                        <input
                          aria-label={t(`سعر وحدة البند ${index + 1}`, `Line ${index + 1} unit price`)}
                          type="number"
                          min="0"
                          step="0.01"
                          value={line.unitPrice}
                          onChange={(e) =>
                            handleLineNumberChange(index, "unitPrice", e.target.value)
                          }
                          className="field-input mono tabular"
                          style={{ padding: "7px 10px", fontSize: "13px" }}
                        />
                      </td>
                      <td
                        className="mono tabular"
                        style={{ textAlign: numAlign, fontWeight: 600 }}
                      >
                        {formatMoney(line.quantity * line.unitPrice, currency)}
                      </td>
                      <td>
                        <button
                          type="button"
                          onClick={() => handleRemoveLine(index)}
                          disabled={lines.length <= 1}
                          aria-label={t(`حذف البند ${index + 1}`, `Remove line ${index + 1}`)}
                          className="btn btn--ghost btn--sm"
                        >
                          ✕
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="field-group">
            <label htmlFor="voucher-notes" className="field-label">
              <span>{t("ملاحظة سريعة (اختياري)", "Quick Note (Optional)")}</span>
            </label>
            <input
              id="voucher-notes"
              name="notes"
              type="text"
              autoComplete="off"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t("مثال: تسليم غداً صباحاً أو رقم المرجع…", "e.g. Deliver tomorrow morning or reference note…")}
              className="field-input"
            />
          </div>
        </div>

        {/* Sticky Footer */}
        <div
          style={{
            padding: "14px 22px",
            background: "var(--wethak-surface)",
            borderTop: "1px solid var(--wethak-border)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "12px",
            flexShrink: 0,
          }}
        >
          <div>
            <div style={{ fontSize: "12.5px", color: "var(--wethak-muted)" }}>
              {t("الإجمالي", "Total")}
            </div>
            <div
              className="tabular"
              style={{ fontSize: "20px", fontWeight: 800, color: "var(--wethak-obsidian)" }}
            >
              {formatMoney(totalAmount, currency || "EGP")}
            </div>
          </div>

          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleSave(false)}
              className="btn btn--secondary"
            >
              {submitting ? t("جارٍ الحفظ…", "Saving…") : t("حفظ كمعلّق", "Save as Pending")}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleSave(true)}
              className="btn btn--primary"
            >
              <CheckIcon size={15} />
              <span>{submitting ? t("جارٍ الحفظ…", "Saving…") : t("تأكيد وحفظ", "Confirm & Save")}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
