import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import toast from "react-hot-toast";
import { WethakLockup } from "../components/brand/WethakLogo";
import { useAuthStore } from "../app/store/auth-store";
import { useAutoLogout } from "../hooks/useAutoLogout";
import { api } from "../lib/api/axios";
import { API_ENDPOINTS } from "../lib/api/endpoints";
import type { AuthContext } from "../features/auth/types";
import { formatDate, formatMoney, formatQuantity, initials } from "../lib/format";
import { useLang } from "../lib/i18n";
import { useWorkspaceStore } from "../features/workspace/workspace-store";
import type { Invoice, InvoiceKind } from "../features/workspace/types";
import { CreateInvoiceModal } from "../features/workspace/components/CreateInvoiceModal";
import { InvoiceDetailModal } from "../features/workspace/components/InvoiceDetailModal";
import {
  AiAssistantView,
  InventoryView,
  InvoicesView,
  PartnersView,
  PaymentsView,
} from "../features/workspace/components/WorkspaceViews";
import { CommandPalette, type NavTarget } from "../components/ui/CommandPalette";
import { SimpleTrendChart } from "../components/ui/SimpleTrendChart";
import {
  AlertCircleIcon,
  ArrowDownLeftIcon,
  ArrowUpRightIcon,
  BoxIcon,
  CheckIcon,
  CloseIcon,
  GlobeIcon,
  HomeIcon,
  LogOutIcon,
  MenuIcon,
  PlusIcon,
  ReceiptIcon,
  RefreshIcon,
  SearchIcon,
  ShoppingBagIcon,
  SlidersIcon,
  SparklesIcon,
  TruckIcon,
  UsersIcon,
  WalletIcon,
} from "../components/ui/Icons";

export type WorkspaceSection =
  | "overview"
  | "invoices"
  | "sales"
  | "purchases"
  | "ledger"
  | "payments"
  | "inventory"
  | "partners"
  | "ai";

function resolveSectionFromPath(pathname: string, tabParam: string | null): WorkspaceSection {
  if (tabParam) {
    if (
      tabParam === "overview" ||
      tabParam === "invoices" ||
      tabParam === "sales" ||
      tabParam === "purchases" ||
      tabParam === "ledger" ||
      tabParam === "payments" ||
      tabParam === "inventory" ||
      tabParam === "partners" ||
      tabParam === "ai"
    ) {
      return tabParam;
    }
  }
  if (pathname.startsWith("/sales-invoices")) return "sales";
  if (pathname.startsWith("/purchase-invoices")) return "purchases";
  if (pathname.startsWith("/general-ledger") || pathname.startsWith("/accounting")) return "ledger";
  if (pathname.startsWith("/payments")) return "payments";
  if (
    pathname.startsWith("/products") ||
    pathname.startsWith("/warehouses") ||
    pathname.startsWith("/stock-") ||
    pathname.startsWith("/product-movements") ||
    pathname.startsWith("/warehouse-balances")
  ) {
    return "inventory";
  }
  if (pathname.startsWith("/partners") || pathname.startsWith("/users")) return "partners";
  if (pathname.startsWith("/ai-assistant")) return "ai";
  return "overview";
}

const SECTION_META: Record<
  WorkspaceSection,
  { titleAr: string; titleEn: string; subtitleAr: string; subtitleEn: string }
> = {
  overview: {
    titleAr: "الرئيسية",
    titleEn: "Home",
    subtitleAr: "ملخص سريع لأرقام عملك وخطواتك التالية",
    subtitleEn: "Live overview of your money, stock, and next actions",
  },
  invoices: {
    titleAr: "الطلبات والفواتير",
    titleEn: "Orders",
    subtitleAr: "كل عمليات البيع والشراء في مكان واحد",
    subtitleEn: "All customer sales and supplier stock purchases",
  },
  sales: {
    titleAr: "المبيعات",
    titleEn: "Sales Orders",
    subtitleAr: "فواتير البيع للعملاء",
    subtitleEn: "Invoices for items sold to customers",
  },
  purchases: {
    titleAr: "المشتريات",
    titleEn: "Purchase Orders",
    subtitleAr: "فواتير شراء المخزون من الموردين",
    subtitleEn: "Bills for stock bought from suppliers",
  },
  ledger: {
    titleAr: "الفلوس (داخل / خارج)",
    titleEn: "Money In / Money Out",
    subtitleAr: "المدفوعات ودفتر الفلوس المتوازن تلقائياً",
    subtitleEn: "Payments and your automatically balanced Money Book",
  },
  payments: {
    titleAr: "الفلوس (داخل / خارج)",
    titleEn: "Money In / Money Out",
    subtitleAr: "سجّل التحصيلات والمدفوعات وراجع دفتر الفلوس",
    subtitleEn: "Record payments received or sent, and inspect your Money Book",
  },
  inventory: {
    titleAr: "المخزون",
    titleEn: "Stock",
    subtitleAr: "تعرّف فوراً على المتوفر وما يحتاج إعادة طلب",
    subtitleEn: "See what is ready, what is low, and restock in one click",
  },
  partners: {
    titleAr: "العملاء والموردون",
    titleEn: "People",
    subtitleAr: "من يشتري منك ومن تشتري منه مع أرصدة واضحة",
    subtitleEn: "Customers and suppliers with plain-language balances",
  },
  ai: {
    titleAr: "المساعد الذكي",
    titleEn: "Ask AI",
    subtitleAr: "اسأل بلغة يومية عن ملفاتك أو مخزونك أو مبيعاتك",
    subtitleEn: "Ask plain questions about your contracts, stock, and numbers",
  },
};

export default function WorkspacePage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { isAr, t, toggleLang } = useLang();
  useAutoLogout();

  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const mode = useAuthStore((state) => state.mode);
  const authContext = useAuthStore((state) => state.authContext);
  const user = useAuthStore((state) => state.user);
  const setAuthContext = useAuthStore((state) => state.setAuthContext);
  const setContextLoading = useAuthStore((state) => state.setContextLoading);
  const logout = useAuthStore((state) => state.logout);

  const snapshot = useWorkspaceStore((state) => state.snapshot);
  const payments = useWorkspaceStore((state) => state.payments);
  const aiDocs = useWorkspaceStore((state) => state.aiDocs);
  const workspaceError = useWorkspaceStore((state) => state.error);
  const isWorkspaceLoading = useWorkspaceStore((state) => state.isLoading);
  const initialize = useWorkspaceStore((state) => state.initialize);
  const resetSampleWorkspace = useWorkspaceStore((state) => state.resetSampleWorkspace);
  const clearWorkspace = useWorkspaceStore((state) => state.clearWorkspace);
  const createInvoice = useWorkspaceStore((state) => state.createInvoice);
  const postInvoice = useWorkspaceStore((state) => state.postInvoice);
  const cancelInvoice = useWorkspaceStore((state) => state.cancelInvoice);
  const addPartner = useWorkspaceStore((state) => state.addPartner);
  const addProduct = useWorkspaceStore((state) => state.addProduct);
  const recordPayment = useWorkspaceStore((state) => state.recordPayment);
  const postPayment = useWorkspaceStore((state) => state.postPayment);
  const adjustStock = useWorkspaceStore((state) => state.adjustStock);
  const addAiDoc = useWorkspaceStore((state) => state.addAiDoc);
  const isDemoMode = mode === "sample";
  const isLiveMode = mode === "live";

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [cmdkOpen, setCmdkOpen] = useState(false);
  const [advancedMode, setAdvancedMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [createModalKind, setCreateModalKind] = useState<InvoiceKind | null>(null);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(null);
  const [postingDraftId, setPostingDraftId] = useState<string | null>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);

  const activeSection = resolveSectionFromPath(location.pathname, searchParams.get("tab"));
  const meta = SECTION_META[activeSection];
  const cur = snapshot.currency || "EGP";

  useEffect(() => {
    void initialize();
  }, [initialize, mode]);

  // Global Cmd+K / Ctrl+K shortcut for power users
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdkOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!profileMenuOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setProfileMenuOpen(false);
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("mousedown", handleClickOutside);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("mousedown", handleClickOutside);
    };
  }, [profileMenuOpen]);

  useEffect(() => {
    if (!isAuthenticated || mode !== "live") return;
    let mounted = true;
    async function fetchContext() {
      setContextLoading(true);
      try {
        const res = await api.get<AuthContext>(API_ENDPOINTS.auth.context);
        if (mounted) setAuthContext(res.data);
      } catch {
        // Keep existing context if offline
      } finally {
        if (mounted) setContextLoading(false);
      }
    }
    fetchContext();
    return () => {
      mounted = false;
    };
  }, [isAuthenticated, mode, setAuthContext, setContextLoading]);

  const selectSection = (section: WorkspaceSection | NavTarget) => {
    setMobileMenuOpen(false);
    setSearchQuery("");
    if (location.pathname !== "/app") {
      navigate(section === "overview" ? "/app" : `/app?tab=${section}`);
    } else {
      setSearchParams(section === "overview" ? {} : { tab: section });
    }
  };

  const handleSignOut = () => {
    setProfileMenuOpen(false);
    navigate("/", { replace: true });
    window.setTimeout(() => {
      clearWorkspace();
      logout();
      toast.success(t("تم تسجيل الخروج.", "Signed out."));
    }, 20);
  };

  const guardDemoAction = (action: () => void, liveMessage?: string) => {
    if (isLiveMode) {
      toast.error(
        liveMessage ??
          t(
            "هذا الإجراء متاح في العرض التوضيحي فقط — لم يُربط بعد بواجهة البرمجة الحية.",
            "This action is demo-only — not wired to the live API yet."
          )
      );
      return;
    }
    try {
      action();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("تعذر تنفيذ الإجراء.", "Could not complete the action."));
    }
  };

  const draftInvoices = snapshot.invoices.filter((i) => i.status === "draft");
  const lowStockRows = snapshot.stock.filter((row) => row.quantity <= row.reorderPoint);

  const selectedInvoice =
    snapshot.invoices.find((i) => i.id === selectedInvoiceId) ?? null;
  const selectedInvoiceJournal = selectedInvoice
    ? snapshot.journal.find(
        (j) =>
          j.id === selectedInvoice.journalEntryId ||
          j.invoiceId === selectedInvoice.id ||
          j.reference === selectedInvoice.number
      ) ?? null
    : null;

  const companyName = authContext?.company?.name || t("شركة وثاق النيل للتجارة", "Wethaq Nile Trading");
  const branchName = authContext?.branch?.name || t("الفرع الرئيسي", "Main Branch");
  const userName = user?.full_name || t("طارق المصري", "Tariq El-Masry");
  const userEmail = user?.email || "admin@wethaq.eg";

  const handleQuickPostDraft = async (inv: Invoice) => {
    setPostingDraftId(inv.id);
    try {
      await postInvoice(inv.id);
      toast.success(
        t(`تم تأكيد وحفظ ${inv.number}.`, `${inv.number} confirmed and saved.`)
      );
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t("فشل تأكيد الفاتورة على الخادم.", "Failed to confirm the invoice on the server.")
      );
    } finally {
      setPostingDraftId(null);
    }
  };

  const isOrdersActive =
    activeSection === "invoices" || activeSection === "sales" || activeSection === "purchases";
  const isMoneyActive = activeSection === "payments" || activeSection === "ledger";

  // Exactly 6 Top-Level Sidebar Items
  const navItems: Array<{
    id: NavTarget;
    label: string;
    icon: React.ReactNode;
    active: boolean;
    badge?: string | number;
    badgeWarn?: boolean;
  }> = [
    {
      id: "overview",
      label: t("الرئيسية", "Home"),
      icon: <HomeIcon size={17} />,
      active: activeSection === "overview",
    },
    {
      id: "invoices",
      label: t("الطلبات", "Orders"),
      icon: <ReceiptIcon size={17} />,
      active: isOrdersActive,
      badge: draftInvoices.length > 0 ? draftInvoices.length : undefined,
      badgeWarn: draftInvoices.length > 0,
    },
    {
      id: "payments",
      label: t("الفلوس", "Money"),
      icon: <WalletIcon size={17} />,
      active: isMoneyActive,
    },
    {
      id: "inventory",
      label: t("المخزون", "Stock"),
      icon: <BoxIcon size={17} />,
      active: activeSection === "inventory",
      badge: snapshot.summary.lowStock > 0 ? snapshot.summary.lowStock : undefined,
      badgeWarn: snapshot.summary.lowStock > 0,
    },
    {
      id: "partners",
      label: t("الأشخاص", "People"),
      icon: <UsersIcon size={17} />,
      active: activeSection === "partners",
    },
    {
      id: "ai",
      label: t("المساعد الذكي", "Ask AI"),
      icon: <SparklesIcon size={17} />,
      active: activeSection === "ai",
    },
  ];

  return (
    <div className="workspace-shell">
      <a href="#workspace-main" className="skip-link">
        {t("الانتقال للمحتوى", "Skip to workspace content")}
      </a>

      {/* Mobile Drawer Backdrop */}
      {mobileMenuOpen && (
        <div
          onClick={() => setMobileMenuOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.45)",
            zIndex: 75,
          }}
          aria-hidden="true"
        />
      )}

      {/* Calm 6-Item Left Sidebar */}
      <aside
        className={`workspace-rail ${mobileMenuOpen ? "workspace-rail--open" : ""}`}
        aria-label={t("القائمة الرئيسية", "Main navigation")}
      >
        <div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "2px 4px 10px" }}>
            <Link to="/app" onClick={() => selectSection("overview")} style={{ textDecoration: "none" }}>
              <WethakLockup height={24} />
            </Link>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label={t("إغلاق القائمة", "Close menu")}
              className="icon-btn mobile-menu-btn"
            >
              <CloseIcon size={16} />
            </button>
          </div>

          <div className="workspace-company-box">
            <div className="workspace-company-avatar">{initials(companyName)}</div>
            <div style={{ minWidth: 0 }}>
              <div
                title={companyName}
                dir="auto"
                style={{
                  fontSize: "13px",
                  fontWeight: 700,
                  color: "var(--wethak-obsidian)",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {companyName}
              </div>
              <div style={{ fontSize: "11.5px", color: "var(--wethak-muted)" }}>
                {branchName}
              </div>
            </div>
          </div>

          <nav className="workspace-nav" aria-label={t("أقسام العمل", "Workspace sections")}>
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => selectSection(item.id)}
                className={`workspace-nav-item ${item.active ? "workspace-nav-item--active" : ""}`}
              >
                <span className="workspace-nav-item__main">
                  {item.icon}
                  <span>{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span
                    className={`workspace-nav-badge ${
                      item.badgeWarn ? "workspace-nav-badge--warn" : ""
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            ))}
          </nav>
        </div>

        {/* Bottom Quiet Utilities */}
        <div style={{ paddingTop: "12px", borderTop: "1px solid var(--wethak-border)", display: "flex", flexDirection: "column", gap: "4px" }}>
          <Link to="/" className="workspace-nav-item" style={{ fontSize: "13px" }}>
            <span className="workspace-nav-item__main">
              <ArrowUpRightIcon size={15} />
              <span>{t("موقع وثاق", "Public Site")}</span>
            </span>
          </Link>
          <button
            type="button"
            onClick={handleSignOut}
            className="workspace-nav-item"
            style={{ color: "var(--wethak-danger)", fontSize: "13px" }}
          >
            <span className="workspace-nav-item__main">
              <LogOutIcon size={15} />
              <span>{t("تسجيل الخروج", "Sign Out")}</span>
            </span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="workspace-main-col">
        {/* Clean Sticky Topbar with Global Cmd+K + Advanced Toggle */}
        <header className="workspace-topbar">
          <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label={t("فتح القائمة", "Open navigation menu")}
              className="btn btn--secondary btn--sm mobile-menu-btn"
              style={{ padding: "7px 9px" }}
            >
              <MenuIcon size={17} />
            </button>

            {/* Global Cmd+K Search Trigger */}
            <button
              type="button"
              onClick={() => setCmdkOpen(true)}
              className="cmdk-trigger"
              aria-label={t("البحث السريع (Ctrl+K)", "Quick search and jump (Cmd+K)")}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                <SearchIcon size={15} />
                <span className="cmdk-trigger__text">
                  {t("ابحث أو انتقل لأي مكان…", "Jump anywhere or search…")}
                </span>
              </span>
              <kbd>⌘K</kbd>
            </button>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
            {/* Progressive Disclosure: Optional Advanced Mode Toggle */}
            <button
              type="button"
              onClick={() => setAdvancedMode((v) => !v)}
              aria-pressed={advancedMode}
              aria-label={t("الوضع المتقدم", "Toggle Advanced mode")}
              className={`advanced-toggle ${advancedMode ? "advanced-toggle--on" : ""}`}
              title={t("إظهار أو إخفاء التفاصيل المحاسبية المتقدمة", "Toggle extra accounting codes & expert columns")}
            >
              <SlidersIcon size={14} />
              <span className="advanced-toggle__text">{t("متقدم", "Advanced")}</span>
            </button>

            <button
              type="button"
              onClick={toggleLang}
              className="lang-pill"
              aria-label={t("التبديل للإنجليزية", "Switch to Arabic")}
            >
              <GlobeIcon size={14} />
              <span>{isAr ? "EN" : "عربي"}</span>
            </button>

            <button
              type="button"
              onClick={() => setCreateModalKind("sale")}
              aria-label={t("عملية بيع جديدة", "New Sale")}
              className="btn btn--primary btn--sm topbar-new-sale-btn"
            >
              <PlusIcon size={15} />
              <span className="topbar-new-sale__text">{t("بيع جديد", "New Sale")}</span>
            </button>

            {/* Profile Dropdown */}
            <div ref={profileMenuRef} style={{ position: "relative" }}>
              <button
                type="button"
                onClick={() => setProfileMenuOpen((prev) => !prev)}
                aria-expanded={profileMenuOpen}
                aria-haspopup="menu"
                aria-label={t("حساب المستخدم", "Account menu")}
                style={{
                  width: "34px",
                  height: "34px",
                  borderRadius: "999px",
                  border: "1px solid var(--wethak-border-strong)",
                  background: "var(--wethak-obsidian)",
                  color: "#FFFFFF",
                  fontSize: "12px",
                  fontWeight: 700,
                  cursor: "pointer",
                  display: "grid",
                  placeItems: "center",
                }}
              >
                {initials(userName)}
              </button>

              {profileMenuOpen && (
                <div
                  role="menu"
                  style={{
                    position: "absolute",
                    insetInlineEnd: 0,
                    top: "calc(100% + 8px)",
                    width: "240px",
                    background: "#FFFFFF",
                    border: "1px solid var(--wethak-border-strong)",
                    borderRadius: "14px",
                    boxShadow: "var(--shadow-lg)",
                    padding: "12px",
                    zIndex: 60,
                  }}
                >
                  <div style={{ paddingBottom: "10px", marginBottom: "8px", borderBottom: "1px solid var(--wethak-border)" }}>
                    <div style={{ fontWeight: 700, fontSize: "13.5px", color: "var(--wethak-obsidian)" }}>
                      {userName}
                    </div>
                    <div style={{ fontSize: "12px", color: "var(--wethak-muted)" }}>
                      {userEmail}
                    </div>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                    {isDemoMode && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          resetSampleWorkspace();
                          setProfileMenuOpen(false);
                          toast.success(t("تمت إعادة البيانات التجريبية.", "Demo data reset."));
                        }}
                        className="btn btn--ghost btn--sm"
                        style={{ justifyContent: "flex-start", width: "100%" }}
                      >
                        <RefreshIcon size={14} />
                        <span>{t("إعادة بيانات التجربة", "Reset Demo Data")}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleSignOut}
                      className="btn btn--ghost btn--sm"
                      style={{ justifyContent: "flex-start", width: "100%", color: "var(--wethak-danger)" }}
                    >
                      <LogOutIcon size={14} />
                      <span>{t("تسجيل الخروج", "Sign Out")}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main id="workspace-main" className="workspace-content">
          {isDemoMode && (
            <div
              role="status"
              style={{
                marginBottom: "16px",
                padding: "12px 14px",
                borderRadius: "12px",
                background: "var(--wethak-brass-tint)",
                border: "1px solid #FCD34D",
                color: "var(--wethak-brass-dark)",
                fontSize: "13px",
                lineHeight: 1.5,
                display: "flex",
                alignItems: "center",
                gap: "10px",
                flexWrap: "wrap",
              }}
            >
              <span className="badge badge--pending" style={{ flexShrink: 0 }}>
                {t("عرض توضيحي", "DEMO")}
              </span>
              <span>
                {t(
                  "أنت في مساحة عمل ببيانات عيّنة محلية — ليست متصلة بحساب خادم حقيقي.",
                  "You are in a labeled sample workspace — not connected to a real server account."
                )}
              </span>
            </div>
          )}

          {isLiveMode && (
            <div
              role="status"
              style={{
                marginBottom: "16px",
                padding: "12px 14px",
                borderRadius: "12px",
                background: "var(--wethak-emerald-tint)",
                border: "1px solid #A7F3D0",
                color: "var(--wethak-emerald-dark)",
                fontSize: "13px",
                lineHeight: 1.5,
                display: "flex",
                alignItems: "center",
                gap: "10px",
                flexWrap: "wrap",
              }}
            >
              <span className="badge badge--ready" style={{ flexShrink: 0 }}>
                <span className="badge__dot" />
                {t("مباشر", "LIVE")}
              </span>
              <span>
                {t(
                  "الفواتير والشركاء والمخزون تُحمَّل من الواجهة الخلفية. المدفوعات والمساعد الذكي وإلغاء الفواتير غير مربوطة بعد — تظهر فارغة أو معطّلة.",
                  "Invoices, partners, and stock load from the API. Payments, Ask AI, and cancel are not wired yet — they stay empty or disabled."
                )}
              </span>
            </div>
          )}

          {workspaceError && (
            <div
              role="alert"
              style={{
                marginBottom: "16px",
                padding: "12px 14px",
                borderRadius: "12px",
                background: "#FEF2F2",
                border: "1px solid #FECACA",
                color: "var(--wethak-danger)",
                fontSize: "13px",
                lineHeight: 1.5,
              }}
            >
              {workspaceError}
            </div>
          )}

          {isWorkspaceLoading && (
            <div style={{ marginBottom: "16px", fontSize: "13px", color: "var(--wethak-muted)" }}>
              {t("جارٍ تحميل بيانات مساحة العمل…", "Loading workspace data…")}
            </div>
          )}

          {/* Page Heading + Optional Inline Filter */}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "flex-end",
              gap: "16px",
              flexWrap: "wrap",
              marginBottom: "22px",
            }}
          >
            <div>
              <h1 style={{ fontSize: "clamp(1.4rem, 2.2vw, 1.75rem)", fontWeight: 800 }}>
                {isAr ? meta.titleAr : meta.titleEn}
              </h1>
              <p style={{ fontSize: "13.5px", color: "var(--wethak-muted)", marginTop: "3px" }}>
                {isAr ? meta.subtitleAr : meta.subtitleEn}
              </p>
            </div>

            {activeSection !== "overview" && activeSection !== "ai" && (
              <div style={{ width: "220px", maxWidth: "100%" }}>
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t("تصفية هذه القائمة…", "Filter this list…")}
                  className="field-input"
                  style={{ padding: "8px 12px", fontSize: "13px" }}
                />
              </div>
            )}
          </div>

          {/* ================= HOME DASHBOARD ================= */}
          {activeSection === "overview" && (
            <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
              {/* 1. Guided Step-by-Step Primary Action Cards */}
              <div className="quick-action-grid" aria-label={t("إجراءات سريعة", "Quick actions")}>
                <button
                  type="button"
                  onClick={() => setCreateModalKind("sale")}
                  className="quick-action-card quick-action-card--sale"
                >
                  <div className="quick-action-card__icon">
                    <ShoppingBagIcon size={20} />
                  </div>
                  <div>
                    <div className="quick-action-card__title">
                      {t("+ عملية بيع جديدة", "+ New Sale")}
                    </div>
                    <div className="quick-action-card__desc">
                      {t("أنشئ فاتورة بيع وحدّث المخزون تلقائياً", "Create a sale & update stock automatically")}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setCreateModalKind("purchase")}
                  className="quick-action-card quick-action-card--purchase"
                >
                  <div className="quick-action-card__icon">
                    <TruckIcon size={20} />
                  </div>
                  <div>
                    <div className="quick-action-card__title">
                      {t("+ إضافة مخزون / شراء", "+ Add Stock")}
                    </div>
                    <div className="quick-action-card__desc">
                      {t("سجّل فاتورة شراء جديدة من مورد", "Log new stock bought from a supplier")}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => selectSection("payments")}
                  className="quick-action-card quick-action-card--money"
                >
                  <div className="quick-action-card__icon">
                    <WalletIcon size={20} />
                  </div>
                  <div>
                    <div className="quick-action-card__title">
                      {t("+ تسجيل دفعة فلوس", "+ Record Money")}
                    </div>
                    <div className="quick-action-card__desc">
                      {t("تحصيل من عميل أو دفع لمورد", "Money in from customers or out to suppliers")}
                    </div>
                  </div>
                </button>
              </div>

              {/* 2. Four Essential Live Metric Cards */}
              <div className="kpi-strip">
                <div className="kpi-card">
                  <div className="kpi-card__label">
                    <span>{t("فلوس داخلة (المبيعات)", "Money In (Sales)")}</span>
                    {advancedMode ? (
                      <span className="mono" style={{ fontSize: "11px" }}>4100</span>
                    ) : (
                      <ArrowDownLeftIcon size={15} style={{ color: "var(--wethak-emerald)" }} />
                    )}
                  </div>
                  <div className="kpi-card__value">{formatMoney(snapshot.summary.sales, cur)}</div>
                  <div className="kpi-card__meta">
                    <span className="badge badge--ready">
                      <span className="badge__dot" />
                      {snapshot.invoices.filter((i) => i.kind === "sale" && i.status === "posted").length}{" "}
                      {t("مكتملة", "ready")}
                    </span>
                  </div>
                </div>

                <div className="kpi-card">
                  <div className="kpi-card__label">
                    <span>{t("فلوس خارجة (المشتريات)", "Money Out (Purchases)")}</span>
                    {advancedMode ? (
                      <span className="mono" style={{ fontSize: "11px" }}>1300</span>
                    ) : (
                      <ArrowUpRightIcon size={15} style={{ color: "var(--wethak-brass-dark)" }} />
                    )}
                  </div>
                  <div className="kpi-card__value">{formatMoney(snapshot.summary.purchases, cur)}</div>
                  <div className="kpi-card__meta">
                    {snapshot.invoices.filter((i) => i.kind === "purchase" && i.status === "posted").length}{" "}
                    {t("فواتير شراء مؤكدة", "confirmed bills")}
                  </div>
                </div>

                <div
                  className="kpi-card kpi-card--clickable"
                  onClick={() => selectSection("partners")}
                >
                  <div className="kpi-card__label">
                    <span>{t("مستحقات لك عند العملاء", "Owed to You")}</span>
                    {advancedMode && <span className="mono" style={{ fontSize: "11px" }}>1200</span>}
                  </div>
                  <div className="kpi-card__value">{formatMoney(snapshot.summary.receivable, cur)}</div>
                  <div className="kpi-card__meta">
                    {t("عليك للموردين:", "You owe:")} {formatMoney(snapshot.summary.payable, cur)}
                  </div>
                </div>

                <div
                  className="kpi-card kpi-card--clickable"
                  onClick={() => selectSection("inventory")}
                >
                  <div className="kpi-card__label">
                    <span>{t("المخزون المتاح", "Stock on Hand")}</span>
                    <BoxIcon size={15} style={{ color: "var(--wethak-muted)" }} />
                  </div>
                  <div className="kpi-card__value">
                    {formatQuantity(snapshot.summary.inventoryQuantity)}
                  </div>
                  <div className="kpi-card__meta">
                    {snapshot.summary.lowStock > 0 ? (
                      <span className="badge badge--pending">
                        <span className="badge__dot" />
                        {snapshot.summary.lowStock} {t("قرب يخلص", "low stock")}
                      </span>
                    ) : (
                      <span className="badge badge--ready">
                        <span className="badge__dot" />
                        {t("المخزون ممتاز", "All healthy")}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* 3. Trend Chart + Needs Attention Panel */}
              <div className="dashboard-grid">
                <SimpleTrendChart invoices={snapshot.invoices} currency={snapshot.currency} />

                {/* Needs Attention — Clear Next Steps with 1-Click Actions */}
                <div className="surface-card">
                  <div className="surface-card__header">
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <AlertCircleIcon size={17} style={{ color: "var(--wethak-brass-dark)" }} />
                      <h2 style={{ fontSize: "15.5px" }}>
                        {t("يحتاج انتباهك", "Needs Your Attention")}
                      </h2>
                    </div>
                    <span className="badge badge--pending">
                      {draftInvoices.length + lowStockRows.length}
                    </span>
                  </div>

                  {draftInvoices.length === 0 && lowStockRows.length === 0 ? (
                    <div style={{ padding: "36px 20px", textAlign: "center", color: "var(--wethak-muted)", fontSize: "13.5px" }}>
                      {t("كل شيء جاهز ومحدّث! لا توجد مهام معلقة.", "All caught up! Nothing needs your attention right now.")}
                    </div>
                  ) : (
                    <div>
                      {draftInvoices.slice(0, 3).map((inv) => (
                        <div key={inv.id} className="activity-row">
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: "13.5px", fontWeight: 600, color: "var(--wethak-obsidian)" }}>
                              {inv.partnerName}
                            </div>
                            <div style={{ fontSize: "12px", color: "var(--wethak-muted)", marginTop: "2px" }}>
                              {t("طلب معلّق", "Pending order")} · {formatMoney(inv.total, cur)}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={postingDraftId === inv.id}
                            onClick={() => handleQuickPostDraft(inv)}
                            className="btn btn--primary btn--sm"
                          >
                            <CheckIcon size={14} />
                            <span>{postingDraftId === inv.id ? t("جارٍ…", "Saving…") : t("تأكيد", "Confirm")}</span>
                          </button>
                        </div>
                      ))}

                      {lowStockRows.slice(0, 3).map((row) => (
                        <div key={row.id} className="activity-row">
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: "13.5px", fontWeight: 600, color: "var(--wethak-obsidian)" }}>
                              {row.productName}
                            </div>
                            <div style={{ fontSize: "12px", color: "var(--wethak-danger)", marginTop: "2px", fontWeight: 600 }}>
                              {t(`متبقي ${row.quantity} فقط`, `Only ${row.quantity} left`)} · {row.warehouseName}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              guardDemoAction(() => {
                                adjustStock(row.id, 10);
                                toast.success(
                                  t(`تمت إضافة 10 وحدات إلى ${row.productName}.`, `Restocked +10 ${row.productName}.`)
                                );
                              });
                            }}
                            className="btn btn--secondary btn--sm"
                          >
                            +10 {t("تعبئة", "Restock")}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* 4. Clean Recent Activity List with 1-Click Actions */}
              <div className="surface-card">
                <div className="surface-card__header">
                  <div>
                    <h2 style={{ fontSize: "15.5px" }}>{t("أحدث النشاطات", "Recent Activity")}</h2>
                    <p style={{ fontSize: "12.5px", color: "var(--wethak-muted)", marginTop: "2px" }}>
                      {t("آخر الطلبات والفواتير مع إجراءات سريعة", "Latest sales and purchases with one-click actions")}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => selectSection("invoices")}
                    className="btn btn--secondary btn--sm"
                  >
                    {t("عرض الكل", "View All Orders")} ({snapshot.invoices.length})
                  </button>
                </div>

                {snapshot.invoices.slice(0, 5).map((inv) => {
                  const isSale = inv.kind === "sale";
                  return (
                    <div key={inv.id} className="activity-row">
                      <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
                        <div
                          style={{
                            width: "36px",
                            height: "36px",
                            borderRadius: "10px",
                            display: "grid",
                            placeItems: "center",
                            flexShrink: 0,
                            background: isSale ? "var(--wethak-emerald-tint)" : "var(--wethak-brass-tint)",
                            color: isSale ? "var(--wethak-emerald)" : "var(--wethak-brass-dark)",
                          }}
                        >
                          {isSale ? <ShoppingBagIcon size={17} /> : <TruckIcon size={17} />}
                        </div>

                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: "14px", color: "var(--wethak-obsidian)" }}>
                            {isSale
                              ? t(`بيع إلى ${inv.partnerName}`, `Sale to ${inv.partnerName}`)
                              : t(`شراء من ${inv.partnerName}`, `Purchase from ${inv.partnerName}`)}
                          </div>
                          <div style={{ fontSize: "12.5px", color: "var(--wethak-muted)", marginTop: "2px" }}>
                            {inv.lines.length} {t("أصناف", "items")} · {formatDate(inv.date)}
                            {advancedMode && (
                              <>
                                {" · "}
                                <span className="mono">{inv.number}</span> · {inv.warehouseName}
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: "inline-flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
                        <span className="tabular" style={{ fontWeight: 700, fontSize: "14px", color: "var(--wethak-obsidian)" }}>
                          {formatMoney(inv.total, cur)}
                        </span>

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
                              : t("معلّق", "Pending")}
                        </span>

                        {inv.status === "draft" ? (
                          <button
                            type="button"
                            disabled={postingDraftId === inv.id}
                            onClick={() => handleQuickPostDraft(inv)}
                            className="btn btn--primary btn--sm"
                          >
                            <CheckIcon size={14} />
                            <span>{t("تأكيد", "Confirm")}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setSelectedInvoiceId(inv.id)}
                            className="btn btn--secondary btn--sm"
                          >
                            {t("عرض", "View")}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ================= SUB-VIEWS ================= */}
          {isOrdersActive && (
            <InvoicesView
              key={activeSection}
              invoices={snapshot.invoices}
              currency={snapshot.currency}
              initialKindFilter={
                activeSection === "sales"
                  ? "sale"
                  : activeSection === "purchases"
                    ? "purchase"
                    : "all"
              }
              searchQuery={searchQuery}
              advancedMode={advancedMode}
              onSelectInvoice={(inv) => setSelectedInvoiceId(inv.id)}
              onPostInvoice={postInvoice}
              onOpenCreate={(kind) => setCreateModalKind(kind)}
            />
          )}

          {isMoneyActive && (
            <PaymentsView
              key={activeSection}
              payments={payments}
              partners={snapshot.partners}
              journal={snapshot.journal}
              searchQuery={searchQuery}
              initialSubTab={activeSection === "ledger" ? "book" : "payments"}
              currency={snapshot.currency}
              advancedMode={advancedMode}
              isLiveMode={isLiveMode}
              onRecordPayment={(input) => {
                if (isLiveMode) {
                  throw new Error(
                    t(
                      "تسجيل المدفوعات غير مربوط بالواجهة الحية بعد.",
                      "Recording payments is not wired to the live API yet."
                    )
                  );
                }
                return recordPayment(input);
              }}
              onPostPayment={(id) => {
                guardDemoAction(() => postPayment(id));
              }}
            />
          )}

          {activeSection === "inventory" && (
            <InventoryView
              snapshot={snapshot}
              searchQuery={searchQuery}
              advancedMode={advancedMode}
              isLiveMode={isLiveMode}
              onAdjustStock={(id, delta) => {
                guardDemoAction(() => adjustStock(id, delta));
              }}
              onAddProduct={(input) => {
                if (isLiveMode) {
                  throw new Error(
                    t(
                      "إضافة الأصناف غير مربوطة بالواجهة الحية بعد.",
                      "Adding products is not wired to the live API yet."
                    )
                  );
                }
                return addProduct(input);
              }}
            />
          )}

          {activeSection === "partners" && (
            <PartnersView
              partners={snapshot.partners}
              currency={snapshot.currency}
              searchQuery={searchQuery}
              advancedMode={advancedMode}
              isLiveMode={isLiveMode}
              onAddPartner={(input) => {
                if (isLiveMode) {
                  throw new Error(
                    t(
                      "إضافة العملاء/الموردين غير مربوطة بالواجهة الحية بعد.",
                      "Adding partners is not wired to the live API yet."
                    )
                  );
                }
                return addPartner(input);
              }}
            />
          )}

          {activeSection === "ai" && (
            <AiAssistantView
              snapshot={snapshot}
              aiDocs={aiDocs}
              isLiveMode={isLiveMode}
              onAddDoc={(title, category, excerpt) => {
                if (isLiveMode) {
                  throw new Error(
                    t(
                      "رفع مستندات المساعد غير مربوط بالواجهة الحية بعد.",
                      "AI document upload is not wired to the live API yet."
                    )
                  );
                }
                return addAiDoc(title, category, excerpt);
              }}
            />
          )}
        </main>
      </div>

      {/* Global Cmd+K Command Palette */}
      <CommandPalette
        open={cmdkOpen}
        onClose={() => setCmdkOpen(false)}
        snapshot={snapshot}
        advancedMode={advancedMode}
        onToggleAdvanced={() => setAdvancedMode((v) => !v)}
        onNavigate={(section) => selectSection(section)}
        onCreateInvoice={(kind) => setCreateModalKind(kind)}
        onSelectInvoice={(inv) => setSelectedInvoiceId(inv.id)}
      />

      {/* Guided Create Order Modal */}
      {createModalKind && (
        <CreateInvoiceModal
          initialKind={createModalKind}
          partners={snapshot.partners}
          products={snapshot.products}
          warehouses={snapshot.warehouses}
          currency={snapshot.currency}
          onClose={() => setCreateModalKind(null)}
          onCreate={async (draft, postImmediately) => {
            try {
              return await createInvoice(draft, postImmediately);
            } catch (err) {
              toast.error(
                err instanceof Error
                  ? err.message
                  : t("فشل إنشاء الفاتورة.", "Failed to create invoice.")
              );
              throw err;
            }
          }}
        />
      )}

      {/* Clean Order Detail Modal */}
      {selectedInvoice && (
        <InvoiceDetailModal
          invoice={selectedInvoice}
          journalEntry={selectedInvoiceJournal}
          currency={snapshot.currency}
          isLiveMode={isLiveMode}
          onClose={() => setSelectedInvoiceId(null)}
          onPost={async (id) => {
            try {
              await postInvoice(id);
            } catch (err) {
              toast.error(
                err instanceof Error
                  ? err.message
                  : t("فشل ترحيل الفاتورة.", "Failed to post invoice.")
              );
              throw err;
            }
          }}
          onCancel={(id) => {
            guardDemoAction(
              () => cancelInvoice(id),
              t(
                "إلغاء الفاتورة غير مربوط بالواجهة الحية بعد.",
                "Cancelling invoices is not wired to the live API yet."
              )
            );
          }}
        />
      )}
    </div>
  );
}
