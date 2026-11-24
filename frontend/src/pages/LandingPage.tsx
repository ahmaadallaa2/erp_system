import { useState } from "react";
import { Link, useNavigate } from "react-router";
import toast from "react-hot-toast";
import { WethakLockup, WethakMark } from "../components/brand/WethakLogo";
import { useAuthStore } from "../app/store/auth-store";
import { formatMoney } from "../lib/format";
import { useLang } from "../lib/i18n";
import {
  AlertCircleIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  BoxIcon,
  CheckCircleIcon,
  CheckIcon,
  GlobeIcon,
  RefreshIcon,
  ShieldCheckIcon,
  ShoppingBagIcon,
  SlidersIcon,
  SparklesIcon,
  TruckIcon,
  WalletIcon,
} from "../components/ui/Icons";

const STOCK_PREVIEW = [
  {
    id: "st-1",
    nameAr: "حبوب قهوة أرابيكا 1 كجم",
    nameEn: "Arabica Coffee Beans 1 kg",
    qty: 30,
    max: 50,
    status: "ready" as const,
    badgeAr: "متوفر",
    badgeEn: "Ready",
  },
  {
    id: "st-2",
    nameAr: "أرز بسمتي 5 كجم",
    nameEn: "Basmati Rice 5 kg",
    qty: 42,
    max: 50,
    status: "ready" as const,
    badgeAr: "متوفر",
    badgeEn: "Ready",
  },
  {
    id: "st-3",
    nameAr: "زيت زيتون بكر 750 مل",
    nameEn: "Extra Virgin Olive Oil 750 ml",
    qty: 8,
    max: 40,
    status: "pending" as const,
    badgeAr: "قرب يخلص",
    badgeEn: "Running low",
  },
  {
    id: "st-4",
    nameAr: "شاي أسود 450 جم",
    nameEn: "Black Tea 450 g",
    qty: 4,
    max: 40,
    status: "danger" as const,
    badgeAr: "يحتاج طلب فوري",
    badgeEn: "Needs attention",
  },
];

const AI_PROMPTS = [
  {
    id: "q1",
    qAr: "هل لنا خصم عند مورد القهوة؟",
    qEn: "Do we get a supplier discount on coffee?",
    sourceAr: "عقد مورد القهوة 2026.pdf",
    sourceEn: "Coffee Supplier Contract 2026.pdf",
    aAr: "نعم. عند شراء أكثر من 100 كيس خلال السنة تحصل على خصم تسوية 5% يُضاف مباشرة لرصيدك.",
    aEn: "Yes. Orders above 100 bags per year unlock a 5% settlement rebate credited directly to your balance.",
  },
  {
    id: "q2",
    qAr: "مهلة الدفع للموردين كام يوم؟",
    qEn: "How many days do we have to pay suppliers?",
    sourceAr: "شروط التوريد والسداد.pdf",
    sourceEn: "Payment Terms Policy.pdf",
    aAr: "مهلة السداد المتفق عليها 30 يوماً من تاريخ الاستلام بدون أي رسوم إضافية.",
    aEn: "Standard payment terms allow 30 days from delivery with zero late fees.",
  },
  {
    id: "q3",
    qAr: "ما الأصناف التي تحتاج إعادة طلب اليوم؟",
    qEn: "Which items need restocking today?",
    sourceAr: "تقرير المخزون المباشر",
    sourceEn: "Live Stock Monitor",
    aAr: "صنفان يحتاجان انتباهك: الشاي الأسود (4 وحدات متبقية) وزيت الزيتون البكر (8 وحدات متبقية).",
    aEn: "Two items need attention: Black Tea (4 units left) and Extra Virgin Olive Oil (8 units left).",
  },
];

export default function LandingPage() {
  const navigate = useNavigate();
  const { isAr, t, toggleLang } = useLang();
  const startSampleSession = useAuthStore((state) => state.startSampleSession);

  // Interactive Hero Mini-ERP State
  const [cash, setCash] = useState(18500);
  const [bags, setBags] = useState(30);
  const [owedToYou, setOwedToYou] = useState(0);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [activityNote, setActivityNote] = useState<{
    ar: string;
    en: string;
    tone: "neutral" | "ready" | "pending" | "info";
  }>({
    ar: "جرب الضغط على أي إجراء بالأعلى وشاهد أرقام عملك تتحدث فوراً.",
    en: "Click any action above and watch cash, stock, and balances update live.",
    tone: "neutral",
  });

  const [activeAiId, setActiveAiId] = useState(AI_PROMPTS[0].id);
  const activeAi = AI_PROMPTS.find((q) => q.id === activeAiId) ?? AI_PROMPTS[0];

  const handleOpenDemo = () => {
    startSampleSession({
      fullName: t("طارق المصري", "Tariq El-Masry"),
      email: "demo@wethaq.eg",
      companyName: t("شركة وثاق للتجارة", "Wethaq Trading Co."),
      branchName: t("الفرع الرئيسي", "Main Branch"),
      jobTitle: t("صاحب العمل", "Owner"),
      userType: "company_admin",
    });
    toast.success(
      t(
        "تم فتح العرض التوضيحي ببيانات عيّنة (ليست حساباً حقيقياً).",
        "Opened labeled demo with sample data (not a real account)."
      )
    );
    navigate("/app");
  };

  const handleSell = () => {
    if (bags < 5) {
      setActivityNote({
        ar: "المخزون لا يكفي لبيع 5 وحدات. اضغط «شراء مخزون» أولاً لإضافة كمية جديدة.",
        en: "Not enough stock to sell 5 units. Click 'Add Stock' first to restock.",
        tone: "pending",
      });
      return;
    }
    setBags((b) => b - 5);
    setOwedToYou((o) => o + 5750);
    setActivityNote({
      ar: "تم تسجيل بيع 5 أكياس قهوة. نقص المخزون 5 وحدات وأُضيف 5,750 ج.م لمستحقاتك عند العميل.",
      en: "Sale recorded for 5 coffee bags. Stock dropped by 5 and 5,750 EGP was added to Owed to You.",
      tone: "ready",
    });
  };

  const handleBuy = () => {
    if (cash < 4300) {
      setActivityNote({
        ar: "النقدية المتاحة غير كافية حالياً. حصّل مستحقات العملاء أو أعد الضبط.",
        en: "Cash on hand is low. Collect a customer payment first or reset the demo.",
        tone: "pending",
      });
      return;
    }
    setCash((c) => c - 4300);
    setBags((b) => b + 10);
    setActivityNote({
      ar: "تم شراء 10 أكياس جديدة بقيمة 4,300 ج.م نقداً. زاد المخزون تلقائياً إلى الرف.",
      en: "Purchased 10 new bags for 4,300 EGP cash. Your stock count updated automatically.",
      tone: "info",
    });
  };

  const handleCollect = () => {
    if (owedToYou <= 0) {
      setActivityNote({
        ar: "لا توجد مبالغ مستحقة حالياً. سجّل عملية بيع أولاً ثم جرّب التحصيل.",
        en: "No unpaid balance yet. Record a sale first, then collect payment.",
        tone: "neutral",
      });
      return;
    }
    const collected = owedToYou;
    setCash((c) => c + collected);
    setOwedToYou(0);
    setActivityNote({
      ar: `تم تحصيل ${formatMoney(collected, "EGP")} من العميل وإضافتها مباشرة للنقدية المتاحة.`,
      en: `Collected ${formatMoney(collected, "EGP")} from customer — now reflected in Cash on Hand.`,
      tone: "ready",
    });
  };

  const handleReset = () => {
    setCash(18500);
    setBags(30);
    setOwedToYou(0);
    setActivityNote({
      ar: "تمت إعادة الأرقام لنقطة البداية. جرّب البيع والشراء والتحصيل.",
      en: "Reset to starting numbers. Try selling, restocking, and collecting cash.",
      tone: "neutral",
    });
  };

  const ForwardArrow = isAr ? ArrowLeftIcon : ArrowRightIcon;

  return (
    <div style={{ minHeight: "100vh", background: "#FFFFFF", display: "flex", flexDirection: "column" }}>
      <a href="#main-content" className="skip-link">
        {t("الانتقال للمحتوى الرئيسي", "Skip to main content")}
      </a>

      {/* Minimal Top Navigation */}
      <header className="landing-header">
        <div className="landing-header__inner">
          <Link to="/" aria-label={t("وثاق — الرئيسية", "Wethaq Home")} style={{ textDecoration: "none" }}>
            <WethakLockup height={30} />
          </Link>

          <nav className="landing-nav" aria-label={t("التنقل الرئيسي", "Primary navigation")}>
            <a href="#how-it-works">{t("كيف يعمل", "How it works")}</a>
            <a href="#why-simple">{t("لماذا وثاق", "Why Wethaq")}</a>
            <a href="#ask-ai">{t("المساعد الذكي", "Ask AI")}</a>
          </nav>

          <div className="landing-actions">
            <button
              type="button"
              onClick={toggleLang}
              className="lang-pill"
              aria-label={t("التبديل إلى الإنجليزية", "Switch to Arabic")}
            >
              <GlobeIcon size={14} />
              <span>{isAr ? "EN" : "العربية"}</span>
            </button>
            <Link to="/login" className="btn btn--ghost btn--sm">
              {t("تسجيل الدخول", "Sign in")}
            </Link>
            <button type="button" onClick={handleOpenDemo} className="btn btn--primary btn--sm landing-header__demo-btn">
              <span>{t("جرّب النظام", "Try Live Demo")}</span>
            </button>
          </div>
        </div>
      </header>

      <main id="main-content" style={{ flex: 1 }}>
        {/* HERO SECTION */}
        <section className="landing-hero">
          <div className="landing-container">
            <div className="landing-hero__grid">
              <div>
                <div
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "7px",
                    padding: "5px 12px",
                    borderRadius: "999px",
                    background: "var(--wethak-emerald-tint)",
                    border: "1px solid #A7F3D0",
                    color: "var(--wethak-emerald-dark)",
                    fontSize: "12.5px",
                    fontWeight: 600,
                    marginBottom: "20px",
                  }}
                >
                  <SparklesIcon size={14} />
                  <span>{t("نظام أعمال بدون منحنى تعلّم", "Zero-Learning-Curve ERP")}</span>
                </div>

                <h1 className="landing-hero__title">
                  {t(
                    "إدارة أعمالك بوضوح تام — بدون دورات أو تعقيد محاسبي.",
                    "Business software anyone can use in 60 seconds."
                  )}
                </h1>

                <p className="landing-hero__lead">
                  {t(
                    "سجّل المبيعات، تابع المخزون، واعرف الفلوس الداخلة والخارجة بواجهة هادئة ولغة يومية واضحة. بسيطة للمبتدئ من أول دقيقة، وسريعة وقوية للمحترفين.",
                    "Run sales, stock, and Money In / Money Out from one calm workspace. Plain everyday words for beginners — with Cmd+K speed and balanced accounting built in for experts."
                  )}
                </p>

                <div className="landing-hero__ctas">
                  <button type="button" onClick={handleOpenDemo} className="btn btn--primary btn--lg">
                    <span>{t("افتح التجربة التفاعلية", "Launch Interactive Demo")}</span>
                    <ForwardArrow size={16} />
                  </button>
                  <Link to="/signup" className="btn btn--secondary btn--lg">
                    {t("إنشاء حساب مجاني", "Create Free Account")}
                  </Link>
                </div>

                <div
                  style={{
                    marginTop: "24px",
                    display: "flex",
                    gap: "20px",
                    flexWrap: "wrap",
                    fontSize: "13px",
                    color: "var(--wethak-muted)",
                    fontWeight: 500,
                  }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                    <CheckIcon size={15} style={{ color: "var(--wethak-emerald)" }} />
                    {t("لغة واضحة بلا مصطلحات معقدة", "Plain language, zero jargon")}
                  </span>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                    <CheckIcon size={15} style={{ color: "var(--wethak-emerald)" }} />
                    {t("اختصارات سريعة Cmd+K", "Instant Cmd+K navigation")}
                  </span>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                    <CheckIcon size={15} style={{ color: "var(--wethak-emerald)" }} />
                    {t("يدعم العربية والإنجليزية", "Full Arabic RTL & English")}
                  </span>
                </div>
              </div>

              {/* Interactive Live Mini-Workspace Card */}
              <div className="playground-frame" aria-label={t("معاينة تفاعلية مباشرة", "Interactive live preview")}>
                <div className="playground-frame__bar">
                  <div style={{ display: "flex", alignItems: "center", gap: "9px" }}>
                    <WethakMark size={20} />
                    <span style={{ fontSize: "13px", fontWeight: 700, color: "var(--wethak-obsidian)" }}>
                      {t("جرّب بنفسك الآن", "Try it right here")}
                    </span>
                    <span className="badge badge--ready">
                      <span className="badge__dot" />
                      {t("مباشر", "Live")}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleReset}
                    className="btn btn--ghost btn--sm"
                    style={{ padding: "5px 9px", fontSize: "12px" }}
                  >
                    <RefreshIcon size={13} />
                    <span>{t("إعادة", "Reset")}</span>
                  </button>
                </div>

                <div style={{ padding: "20px", display: "flex", flexDirection: "column", gap: "16px" }}>
                  {/* 3 Clean Live Numbers */}
                  <div className="playground-kpi-grid">
                    <div
                      className="playground-kpi-card"
                      style={{
                        padding: "13px 12px",
                        borderRadius: "12px",
                        background: "var(--wethak-surface)",
                        border: "1px solid var(--wethak-border)",
                      }}
                    >
                      <div style={{ fontSize: "11.5px", fontWeight: 600, color: "var(--wethak-muted)" }}>
                        {t("النقدية المتاحة", "Cash on Hand")}
                      </div>
                      <div className="tabular playground-kpi-card__val" style={{ fontSize: "16px", fontWeight: 800, color: "var(--wethak-obsidian)", marginTop: "4px", whiteSpace: "nowrap" }}>
                        {formatMoney(cash, "EGP")}
                      </div>
                    </div>

                    <div
                      className="playground-kpi-card"
                      style={{
                        padding: "13px 12px",
                        borderRadius: "12px",
                        background: "var(--wethak-surface)",
                        border: "1px solid var(--wethak-border)",
                      }}
                    >
                      <div style={{ fontSize: "11.5px", fontWeight: 600, color: "var(--wethak-muted)" }}>
                        {t("المخزون (قهوة)", "Stock (Coffee)")}
                      </div>
                      <div className="tabular playground-kpi-card__val" style={{ fontSize: "16px", fontWeight: 800, color: "var(--wethak-obsidian)", marginTop: "4px", whiteSpace: "nowrap" }}>
                        {bags} {t("كيس", "bags")}
                      </div>
                    </div>

                    <div
                      className="playground-kpi-card"
                      style={{
                        padding: "13px 12px",
                        borderRadius: "12px",
                        background: owedToYou > 0 ? "var(--wethak-brass-tint)" : "var(--wethak-surface)",
                        border: owedToYou > 0 ? "1px solid #FDE68A" : "1px solid var(--wethak-border)",
                      }}
                    >
                      <div style={{ fontSize: "11.5px", fontWeight: 600, color: owedToYou > 0 ? "var(--wethak-brass-dark)" : "var(--wethak-muted)" }}>
                        {t("مستحقات لك", "Owed to You")}
                      </div>
                      <div className="tabular playground-kpi-card__val" style={{ fontSize: "16px", fontWeight: 800, color: "var(--wethak-obsidian)", marginTop: "4px", whiteSpace: "nowrap" }}>
                        {formatMoney(owedToYou, "EGP")}
                      </div>
                    </div>
                  </div>

                  {/* 3 Guided Action Buttons */}
                  <div className="playground-btn-grid">
                    <button
                      type="button"
                      onClick={handleSell}
                      className="btn btn--primary"
                      style={{ flexDirection: "column", gap: "6px", padding: "12px 10px", fontSize: "12.5px" }}
                    >
                      <ShoppingBagIcon size={18} />
                      <span>{t("+ بيع 5 أكياس", "+ Sell 5 Bags")}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleBuy}
                      className="btn btn--secondary"
                      style={{ flexDirection: "column", gap: "6px", padding: "12px 10px", fontSize: "12.5px" }}
                    >
                      <TruckIcon size={18} style={{ color: "var(--wethak-brass-dark)" }} />
                      <span>{t("+ شراء مخزون", "+ Add Stock")}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleCollect}
                      className="btn btn--secondary"
                      style={{ flexDirection: "column", gap: "6px", padding: "12px 10px", fontSize: "12.5px" }}
                    >
                      <WalletIcon size={18} style={{ color: "var(--wethak-info)" }} />
                      <span>{t("تحصيل دفعة", "Collect Cash")}</span>
                    </button>
                  </div>

                  {/* Plain-Language Feedback Strip */}
                  <div
                    style={{
                      padding: "12px 14px",
                      borderRadius: "11px",
                      background:
                        activityNote.tone === "ready"
                          ? "var(--wethak-emerald-tint)"
                          : activityNote.tone === "pending"
                            ? "var(--wethak-brass-tint)"
                            : activityNote.tone === "info"
                              ? "var(--wethak-info-light)"
                              : "var(--wethak-surface)",
                      border:
                        activityNote.tone === "ready"
                          ? "1px solid #A7F3D0"
                          : activityNote.tone === "pending"
                            ? "1px solid #FDE68A"
                            : activityNote.tone === "info"
                              ? "1px solid var(--wethak-info-border)"
                              : "1px solid var(--wethak-border)",
                      fontSize: "13px",
                      fontWeight: 500,
                      color: "var(--wethak-ink)",
                      lineHeight: 1.55,
                    }}
                  >
                    {isAr ? activityNote.ar : activityNote.en}
                  </div>

                  {/* Progressive Disclosure: Optional Expert/Accountant Toggle */}
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                    <button
                      type="button"
                      onClick={() => setShowAdvanced((v) => !v)}
                      className={`advanced-toggle ${showAdvanced ? "advanced-toggle--on" : ""}`}
                      style={{ padding: "5px 10px", fontSize: "12px" }}
                    >
                      <SlidersIcon size={13} />
                      <span>
                        {showAdvanced
                          ? t("إخفاء الوضع المتقدم", "Hide Advanced")
                          : t("الوضع المتقدم (للمحاسبين)", "Advanced (Accountant view)")}
                      </span>
                    </button>

                    <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "12px", fontWeight: 600, color: "var(--wethak-emerald-dark)" }}>
                      <ShieldCheckIcon size={14} />
                      {t("الدفتر متوازن تلقائياً", "Auto-balanced ledger")}
                    </span>
                  </div>

                  {showAdvanced && (
                    <div
                      className="mono"
                      style={{
                        padding: "12px 14px",
                        borderRadius: "10px",
                        background: "var(--wethak-obsidian)",
                        color: "#E2E8F0",
                        fontSize: "12px",
                        lineHeight: 1.6,
                      }}
                    >
                      {t(
                        "قيد يومية مزدوج تلقائي (مدين = دائن) لكل حركة بيع وشراء وتحصيل — جاهز للتدقيق والمراجعة في أي وقت.",
                        "Balanced double-entry journal (Dr = Cr) is written automatically on every sale, restock, and payment."
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* HOW IT WORKS — 3 GUIDED STEPS */}
        <section id="how-it-works" className="landing-section landing-section--tinted">
          <div className="landing-container">
            <div style={{ maxWidth: "560px", marginBottom: "36px" }}>
              <h2 style={{ fontSize: "clamp(1.65rem, 3vw, 2.25rem)", marginBottom: "10px" }}>
                {t("ثلاث خطوات واضحة. بدون أي دليل مستخدم.", "Three clear steps. Zero training manual.")}
              </h2>
              <p style={{ color: "var(--wethak-muted)", fontSize: "15.5px", lineHeight: 1.6 }}>
                {t(
                  "كل شاشة مصممة بحيث تعرف خطوتك التالية فوراً دون البحث وسط قوائم متداخلة.",
                  "Every screen has one obvious next step, with advanced controls tucked cleanly out of the way."
                )}
              </p>
            </div>

            <div className="landing-grid-3">
              <div className="feature-card">
                <div className="feature-icon-box">
                  <BoxIcon size={20} />
                </div>
                <h3 style={{ fontSize: "17px", marginBottom: "8px" }}>
                  {t("1. أضف أصنافك ببساطة", "1. Add what you sell")}
                </h3>
                <p style={{ color: "var(--wethak-muted)", fontSize: "14px", lineHeight: 1.6 }}>
                  {t(
                    "اسم الصنف، السعر، والكمية المتوفرة فقط. يمكنك تفعيل الأكواد والتكاليف لاحقاً من الوضع المتقدم.",
                    "Enter the item name, price, and starting count. SKUs and cost margins stay optional under Advanced."
                  )}
                </p>
              </div>

              <div className="feature-card">
                <div className="feature-icon-box">
                  <ShoppingBagIcon size={20} />
                </div>
                <h3 style={{ fontSize: "17px", marginBottom: "8px" }}>
                  {t("2. سجّل البيع أو الشراء بنقرة", "2. Log sales & restocks in seconds")}
                </h3>
                <p style={{ color: "var(--wethak-muted)", fontSize: "14px", lineHeight: 1.6 }}>
                  {t(
                    "اختر العميل أو المورد وحدد الكمية. كل الحسابات والإجماليات تُحسب تلقائياً أمامك.",
                    "Pick a customer or supplier, adjust quantities with one tap, and confirm. Totals calculate live."
                  )}
                </p>
              </div>

              <div className="feature-card">
                <div className="feature-icon-box">
                  <CheckCircleIcon size={20} />
                </div>
                <h3 style={{ fontSize: "17px", marginBottom: "8px" }}>
                  {t("3. المخزون والفلوس تتحدث وحدها", "3. Stock & money stay in sync")}
                </h3>
                <p style={{ color: "var(--wethak-muted)", fontSize: "14px", lineHeight: 1.6 }}>
                  {t(
                    "ينقص المخزون، تتحدث أرصدة العملاء والموردين، وتبقى حساباتك متوازنة 100% دون أي جهد يدوي.",
                    "Inventory quantities, customer balances, and your Money Book update together automatically."
                  )}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* WHY SIMPLE + VISUAL STOCK CLARITY */}
        <section id="why-simple" className="landing-section">
          <div className="landing-container">
            <div className="landing-grid-2" style={{ alignItems: "center" }}>
              <div>
                <h2 style={{ fontSize: "clamp(1.65rem, 3vw, 2.2rem)", marginBottom: "12px" }}>
                  {t("حالة المخزون واضحة من أول نظرة", "Visual-first clarity across every screen")}
                </h2>
                <p style={{ color: "var(--wethak-muted)", fontSize: "15.5px", lineHeight: 1.65, marginBottom: "22px" }}>
                  {t(
                    "بدلاً من جداول مزدحمة بأعمدة غير مفهومة، يستخدم وثاق ألواناً واضحة: الأخضر يعني جاهز، الأصفر يعني قرب ينفد، والأحمر يعني يحتاج تدخل فوري.",
                    "Instead of walls of spreadsheets, Wethaq uses calm status badges and clear meters: green means ready, amber means pending or low, and red highlights what needs attention right now."
                  )}
                </p>

                <div style={{ display: "flex", flexDirection: "column", gap: "12px", marginBottom: "24px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px", fontSize: "14px", color: "var(--wethak-ink-secondary)" }}>
                    <CheckCircleIcon size={18} style={{ color: "var(--wethak-emerald)", flexShrink: 0 }} />
                    <span>{t("تحديث الكميات بضغطة واحدة (+1 أو +10) مباشرة من القائمة", "One-click restock (+1 / +10) directly from your stock view")}</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px", fontSize: "14px", color: "var(--wethak-ink-secondary)" }}>
                    <AlertCircleIcon size={18} style={{ color: "var(--wethak-brass)", flexShrink: 0 }} />
                    <span>{t("تنبيهات فورية للأصناف التي اقتربت من النفاد", "Automatic highlights when items run low before you run out")}</span>
                  </div>
                </div>

                <button type="button" onClick={handleOpenDemo} className="btn btn--secondary">
                  <span>{t("استكشف لوحة المخزون", "Explore Stock View")}</span>
                  <ForwardArrow size={15} />
                </button>
              </div>

              <div className="surface-card" style={{ padding: "22px", display: "flex", flexDirection: "column", gap: "16px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontSize: "14px", fontWeight: 700, color: "var(--wethak-obsidian)" }}>
                    {t("مستوى المخزون المباشر", "Live Stock Health")}
                  </span>
                  <span style={{ fontSize: "12px", color: "var(--wethak-muted)" }}>
                    {t("4 أصناف", "4 items")}
                  </span>
                </div>

                {STOCK_PREVIEW.map((item) => {
                  const pct = Math.min(100, Math.round((item.qty / item.max) * 100));
                  const barColor =
                    item.status === "ready"
                      ? "var(--wethak-emerald)"
                      : item.status === "pending"
                        ? "var(--wethak-brass)"
                        : "var(--wethak-danger)";
                  return (
                    <div key={item.id}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", marginBottom: "7px" }}>
                        <span style={{ fontSize: "13.5px", fontWeight: 600, color: "var(--wethak-ink)" }}>
                          {isAr ? item.nameAr : item.nameEn}
                        </span>
                        <div style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                          <span className="tabular" style={{ fontSize: "12.5px", fontWeight: 700, color: "var(--wethak-ink-secondary)" }}>
                            {item.qty}
                          </span>
                          <span className={`badge badge--${item.status}`}>
                            <span className="badge__dot" />
                            {isAr ? item.badgeAr : item.badgeEn}
                          </span>
                        </div>
                      </div>
                      <div className="stock-meter">
                        <div className="stock-meter__fill" style={{ width: `${pct}%`, background: barColor }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* ASK AI SECTION */}
        <section id="ask-ai" className="landing-section landing-section--tinted">
          <div className="landing-container">
            <div style={{ maxWidth: "580px", marginBottom: "28px" }}>
              <h2 style={{ fontSize: "clamp(1.65rem, 3vw, 2.2rem)", marginBottom: "10px" }}>
                {t("اسأل عن ملفاتك وأرقامك بلغة طبيعية", "Ask plain questions about your files & numbers")}
              </h2>
              <p style={{ color: "var(--wethak-muted)", fontSize: "15.5px", lineHeight: 1.6 }}>
                {t(
                  "ارفع عقود الموردين أو اتفاقيات العملاء واسأل المساعد الذكي مباشرة للحصول على إجابة فورية وموثقة.",
                  "Drop supplier agreements or customer contracts and ask a normal question to get a clear, cited answer."
                )}
              </p>
            </div>

            <div className="surface-card" style={{ padding: "24px", maxWidth: "860px" }}>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "18px" }}>
                {AI_PROMPTS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveAiId(item.id)}
                    className={`btn btn--sm ${activeAi.id === item.id ? "btn--obsidian" : "btn--secondary"}`}
                  >
                    {isAr ? item.qAr : item.qEn}
                  </button>
                ))}
              </div>

              <div
                style={{
                  padding: "18px 20px",
                  borderRadius: "14px",
                  background: "var(--wethak-emerald-tint)",
                  border: "1px solid #A7F3D0",
                }}
              >
                <div
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    fontSize: "12px",
                    fontWeight: 700,
                    color: "var(--wethak-emerald-dark)",
                    marginBottom: "8px",
                  }}
                >
                  <SparklesIcon size={14} />
                  <span>{t("إجابة وثاق", "Wethaq AI")}</span>
                  <span style={{ color: "var(--wethak-muted)", fontWeight: 500 }}>
                    ({isAr ? activeAi.sourceAr : activeAi.sourceEn})
                  </span>
                </div>
                <p style={{ fontSize: "15.5px", fontWeight: 600, color: "var(--wethak-obsidian)", lineHeight: 1.6 }}>
                  {isAr ? activeAi.aAr : activeAi.aEn}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* BOTTOM CTA */}
        <section style={{ padding: "64px 24px", background: "var(--wethak-obsidian)", color: "#FFFFFF" }}>
          <div className="landing-container" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "24px", flexWrap: "wrap" }}>
            <div style={{ maxWidth: "560px" }}>
              <h2 style={{ color: "#FFFFFF", fontSize: "clamp(1.6rem, 3vw, 2.2rem)", marginBottom: "8px" }}>
                {t("جرّب أبسط نظام ERP في 10 ثوانٍ", "Try the simplest ERP in 10 seconds")}
              </h2>
              <p style={{ color: "#CBD5E1", fontSize: "15.5px" }}>
                {t(
                  "افتح مساحة العمل التفاعلية مباشرة — بدون تسجيل أو كلمة مرور.",
                  "Open the full interactive workspace immediately — no email or credit card needed."
                )}
              </p>
            </div>
            <button type="button" onClick={handleOpenDemo} className="btn btn--primary btn--lg">
              <span>{t("افتح التجربة الآن", "Launch Live Demo")}</span>
              <ForwardArrow size={16} />
            </button>
          </div>
        </section>
      </main>

      <footer style={{ padding: "22px 24px", borderTop: "1px solid var(--wethak-border)", background: "#FFFFFF" }}>
        <div className="landing-container" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", flexWrap: "wrap", fontSize: "13px", color: "var(--wethak-muted)" }}>
          <WethakLockup height={22} />
          <span>{t("وثاق — إدارة أعمال بسيطة وواضحة", "Wethaq — Zero-Learning-Curve ERP")}</span>
        </div>
      </footer>
    </div>
  );
}
