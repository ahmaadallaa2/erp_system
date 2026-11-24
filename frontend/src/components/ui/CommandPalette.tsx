import { useEffect, useMemo, useRef, useState } from "react";
import { formatMoney } from "../../lib/format";
import { useLang } from "../../lib/i18n";
import type { Invoice, InvoiceKind, Snapshot } from "../../features/workspace/types";
import {
  BoxIcon,
  CloseIcon,
  GlobeIcon,
  HomeIcon,
  PlusIcon,
  ReceiptIcon,
  SearchIcon,
  SlidersIcon,
  SparklesIcon,
  UsersIcon,
  WalletIcon,
} from "./Icons";

export type NavTarget = "overview" | "invoices" | "payments" | "inventory" | "partners" | "ai";

type CommandPaletteProps = {
  open: boolean;
  onClose: () => void;
  snapshot: Snapshot;
  advancedMode: boolean;
  onToggleAdvanced: () => void;
  onNavigate: (section: NavTarget) => void;
  onCreateInvoice: (kind: InvoiceKind) => void;
  onSelectInvoice: (invoice: Invoice) => void;
};

type CommandItem = {
  id: string;
  group: "actions" | "pages" | "records";
  label: string;
  hint?: string;
  icon: React.ReactNode;
  run: () => void;
};

export function CommandPalette({
  open,
  onClose,
  snapshot,
  advancedMode,
  onToggleAdvanced,
  onNavigate,
  onCreateInvoice,
  onSelectInvoice,
}: CommandPaletteProps) {
  const { isAr, t, toggleLang } = useLang();
  const [query, setQuery] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const cur = snapshot.currency || "EGP";

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setSelectedIdx(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(timer);
  }, [open]);

  const items = useMemo<CommandItem[]>(() => {
    const q = query.trim().toLowerCase();

    const quickActions: CommandItem[] = [
      {
        id: "act-sale",
        group: "actions",
        label: t("عملية بيع جديدة", "New Sale"),
        hint: t("إنشاء فاتورة بيع وتحديث المخزن", "Create sale & update stock"),
        icon: <PlusIcon size={16} />,
        run: () => {
          onClose();
          onCreateInvoice("sale");
        },
      },
      {
        id: "act-purchase",
        group: "actions",
        label: t("شراء بضاعة / إضافة مخزون", "Add Stock / New Purchase"),
        hint: t("شراء أصناف من مورد", "Buy stock from a supplier"),
        icon: <PlusIcon size={16} />,
        run: () => {
          onClose();
          onCreateInvoice("purchase");
        },
      },
      {
        id: "act-payment",
        group: "actions",
        label: t("تسجيل دفعة فلوس (داخل / خارج)", "Record Money In / Out"),
        hint: t("الانتقال لصفحة الفلوس والمدفوعات", "Open Money & Payments"),
        icon: <WalletIcon size={16} />,
        run: () => {
          onClose();
          onNavigate("payments");
        },
      },
      {
        id: "act-advanced",
        group: "actions",
        label: advancedMode
          ? t("إيقاف الوضع المتقدم (عرض مبسط)", "Turn Off Advanced Mode (Simple View)")
          : t("تفعيل الوضع المتقدم (تفاصيل المحاسبين)", "Turn On Advanced Mode (Expert Details)"),
        hint: t("إظهار أو إخفاء الأكواد والقيود المحاسبية", "Toggle account codes & extra columns"),
        icon: <SlidersIcon size={16} />,
        run: () => {
          onToggleAdvanced();
          onClose();
        },
      },
      {
        id: "act-lang",
        group: "actions",
        label: isAr ? "Switch to English" : "التحويل إلى العربية",
        hint: isAr ? "LTR English Interface" : "واجهة عربية كاملة",
        icon: <GlobeIcon size={16} />,
        run: () => {
          toggleLang();
          onClose();
        },
      },
    ];

    const pages: CommandItem[] = [
      {
        id: "nav-home",
        group: "pages",
        label: t("الرئيسية", "Home Dashboard"),
        hint: t("الملخص والاتجاهات", "Overview & live metrics"),
        icon: <HomeIcon size={16} />,
        run: () => {
          onNavigate("overview");
          onClose();
        },
      },
      {
        id: "nav-orders",
        group: "pages",
        label: t("الطلبات والفواتير", "Orders & Bills"),
        hint: `${snapshot.invoices.length} ${t("سجل", "orders")}`,
        icon: <ReceiptIcon size={16} />,
        run: () => {
          onNavigate("invoices");
          onClose();
        },
      },
      {
        id: "nav-money",
        group: "pages",
        label: t("الفلوس (داخل / خارج)", "Money In / Out"),
        hint: t("المدفوعات ودفتر الفلوس", "Payments & Money Book"),
        icon: <WalletIcon size={16} />,
        run: () => {
          onNavigate("payments");
          onClose();
        },
      },
      {
        id: "nav-stock",
        group: "pages",
        label: t("المخزون", "Stock"),
        hint: `${snapshot.products.length} ${t("أصناف", "items")}`,
        icon: <BoxIcon size={16} />,
        run: () => {
          onNavigate("inventory");
          onClose();
        },
      },
      {
        id: "nav-people",
        group: "pages",
        label: t("العملاء والموردين", "People"),
        hint: `${snapshot.partners.length} ${t("جهة", "contacts")}`,
        icon: <UsersIcon size={16} />,
        run: () => {
          onNavigate("partners");
          onClose();
        },
      },
      {
        id: "nav-ai",
        group: "pages",
        label: t("اسأل الذكاء الاصطناعي", "Ask AI"),
        hint: t("تحليل العقود والأرقام", "Ask about files & numbers"),
        icon: <SparklesIcon size={16} />,
        run: () => {
          onNavigate("ai");
          onClose();
        },
      },
    ];

    const records: CommandItem[] = [];
    if (q) {
      for (const inv of snapshot.invoices) {
        if (
          inv.number.toLowerCase().includes(q) ||
          inv.partnerName.toLowerCase().includes(q)
        ) {
          records.push({
            id: `inv-${inv.id}`,
            group: "records",
            label: `${inv.partnerName} — ${inv.number}`,
            hint: formatMoney(inv.total, cur),
            icon: <ReceiptIcon size={16} />,
            run: () => {
              onClose();
              onSelectInvoice(inv);
            },
          });
        }
      }
      for (const prod of snapshot.products) {
        if (prod.name.toLowerCase().includes(q) || prod.sku.toLowerCase().includes(q)) {
          records.push({
            id: `prod-${prod.id}`,
            group: "records",
            label: prod.name,
            hint: `${prod.sku} · ${formatMoney(prod.salePrice, cur)}`,
            icon: <BoxIcon size={16} />,
            run: () => {
              onNavigate("inventory");
              onClose();
            },
          });
        }
      }
      for (const partner of snapshot.partners) {
        if (partner.name.toLowerCase().includes(q) || partner.code.toLowerCase().includes(q)) {
          records.push({
            id: `partner-${partner.id}`,
            group: "records",
            label: partner.name,
            hint: partner.type === "customer" ? t("عميل", "Customer") : t("مورد", "Supplier"),
            icon: <UsersIcon size={16} />,
            run: () => {
              onNavigate("partners");
              onClose();
            },
          });
        }
      }
    }

    const combined = [...quickActions, ...pages, ...records];
    if (!q) return combined;
    return combined.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        (item.hint && item.hint.toLowerCase().includes(q))
    );
  }, [
    query,
    snapshot,
    advancedMode,
    isAr,
    t,
    cur,
    onClose,
    onCreateInvoice,
    onNavigate,
    onSelectInvoice,
    onToggleAdvanced,
    toggleLang,
  ]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIdx((prev) => (items.length ? (prev + 1) % items.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIdx((prev) => (items.length ? (prev - 1 + items.length) % items.length : 0));
      } else if (e.key === "Enter" && items[selectedIdx]) {
        e.preventDefault();
        items[selectedIdx].run();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, items, selectedIdx, onClose]);

  if (!open) return null;

  const groupLabel = (g: CommandItem["group"]) => {
    if (g === "actions") return t("إجراءات سريعة", "Quick Actions");
    if (g === "pages") return t("الانتقال السريع", "Go To");
    return t("نتائج مطابقة", "Matching Records");
  };

  const groups: CommandItem["group"][] = ["actions", "pages", "records"];

  return (
    <div
      className="cmdk-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t("البحث والأوامر السريعة", "Command palette")}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="cmdk-panel">
        <div className="cmdk-input-row">
          <span style={{ color: "var(--wethak-muted)", display: "inline-flex" }}>
            <SearchIcon size={18} />
          </span>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIdx(0);
            }}
            placeholder={t(
              "ابحث عن فاتورة، صنف، عميل، أو اكتب أمر (مثل: بيع جديد)…",
              "Jump to any page, invoice, customer, or type an action…"
            )}
            className="cmdk-input"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label={t("إغلاق", "Close")}
            className="icon-btn"
          >
            <CloseIcon size={16} />
          </button>
        </div>

        <div className="cmdk-list" role="listbox">
          {items.length === 0 ? (
            <div style={{ padding: "32px 20px", textAlign: "center", color: "var(--wethak-muted)", fontSize: "14px" }}>
              {t("لا توجد نتائج مطابقة لهذا البحث.", "No matching actions or records.")}
            </div>
          ) : (
            groups.map((group) => {
              const groupItems = items.filter((item) => item.group === group);
              if (groupItems.length === 0) return null;
              return (
                <div key={group} style={{ marginBottom: "8px" }}>
                  <div className="cmdk-group-title">{groupLabel(group)}</div>
                  {groupItems.map((item) => {
                    const globalIdx = items.indexOf(item);
                    const active = globalIdx === selectedIdx;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="option"
                        aria-selected={active}
                        onMouseEnter={() => setSelectedIdx(globalIdx)}
                        onClick={item.run}
                        className={`cmdk-item ${active ? "cmdk-item--active" : ""}`}
                      >
                        <span className="cmdk-item__icon">{item.icon}</span>
                        <span style={{ flex: 1, textAlign: "start", fontWeight: 600 }}>
                          {item.label}
                        </span>
                        {item.hint && (
                          <span style={{ fontSize: "12px", color: "var(--wethak-muted)" }}>
                            {item.hint}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>

        <div className="cmdk-footer">
          <span>
            <kbd>↑</kbd> <kbd>↓</kbd> {t("للتنقل", "to navigate")}
          </span>
          <span>
            <kbd>↵</kbd> {t("للفتح", "to open")}
          </span>
          <span>
            <kbd>Esc</kbd> {t("للإغلاق", "to close")}
          </span>
        </div>
      </div>
    </div>
  );
}
