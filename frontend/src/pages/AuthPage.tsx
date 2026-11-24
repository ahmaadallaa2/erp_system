import { useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import toast from "react-hot-toast";
import { WethakLockup } from "../components/brand/WethakLogo";
import { useAuthStore } from "../app/store/auth-store";
import { login } from "../lib/api/auth/login";
import type { UserRole } from "../features/auth/types";
import { useLang } from "../lib/i18n";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BoxIcon,
  BuildingIcon,
  GlobeIcon,
  ShoppingBagIcon,
  SparklesIcon,
  UsersIcon,
} from "../components/ui/Icons";

type AuthPageProps = {
  initialMode?: "login" | "signup";
};

const QUICK_PROFILES = [
  {
    labelAr: "صاحب العمل (صلاحية كاملة)",
    labelEn: "Business Owner (Full Access)",
    fullNameAr: "طارق المصري",
    fullNameEn: "Tariq El-Masry",
    email: "admin@wethaq.eg",
    companyNameAr: "شركة وثاق النيل للتجارة",
    companyNameEn: "Wethaq Nile Trading Co.",
    branchNameAr: "الفرع الرئيسي",
    branchNameEn: "Main Branch",
    jobTitleAr: "صاحب العمل",
    jobTitleEn: "Owner",
    userType: "company_admin" as UserRole,
  },
  {
    labelAr: "مدير فرع ومخزن",
    labelEn: "Branch & Stock Manager",
    fullNameAr: "نورهان منصور",
    fullNameEn: "Nourhan Mansour",
    email: "nourhan@wethaq.eg",
    companyNameAr: "شركة وثاق للوجستيات",
    companyNameEn: "Wethaq Logistics",
    branchNameAr: "فرع الإسكندرية",
    branchNameEn: "Alexandria Branch",
    jobTitleAr: "مدير فرع",
    jobTitleEn: "Branch Manager",
    userType: "branch_manager" as UserRole,
  },
];

function loginErrorMessage(err: unknown, t: (ar: string, en: string) => string): string {
  const detail =
    typeof err === "object" &&
    err !== null &&
    "response" in err &&
    typeof (err as { response?: { data?: { detail?: unknown } } }).response?.data?.detail === "string"
      ? (err as { response: { data: { detail: string } } }).response.data.detail
      : null;

  if (detail) return detail;

  const status =
    typeof err === "object" &&
    err !== null &&
    "response" in err &&
    typeof (err as { response?: { status?: number } }).response?.status === "number"
      ? (err as { response: { status: number } }).response.status
      : null;

  if (status === 401 || status === 403) {
    return t("البريد أو كلمة المرور غير صحيحة.", "Incorrect email or password.");
  }
  if (status === 429) {
    return t("محاولات كثيرة. حاول مرة أخرى بعد قليل.", "Too many attempts. Try again shortly.");
  }
  if (!status) {
    return t(
      "تعذر الاتصال بالخادم. تحقق من تشغيل الواجهة الخلفية أو استخدم التجربة التجريبية.",
      "Could not reach the server. Check that the API is running, or use the labeled demo."
    );
  }
  return t("فشل تسجيل الدخول. حاول مرة أخرى.", "Sign-in failed. Please try again.");
}

export default function AuthPage({ initialMode }: AuthPageProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const { isAr, t, toggleLang } = useLang();

  const isSignup =
    initialMode === "signup" || location.pathname.startsWith("/signup");

  const setTokens = useAuthStore((state) => state.setTokens);
  const startSampleSession = useAuthStore((state) => state.startSampleSession);

  const [fullName, setFullName] = useState(isAr ? "طارق المصري" : "Tariq El-Masry");
  const [companyName, setCompanyName] = useState(
    isAr ? "شركة وثاق النيل للتجارة" : "Wethaq Nile Trading Co."
  );
  const [branchName, setBranchName] = useState(isAr ? "الفرع الرئيسي" : "Main Branch");
  const [jobTitle, setJobTitle] = useState(isAr ? "صاحب العمل" : "Owner");
  const [userType, setUserType] = useState<UserRole>("company_admin");
  const [email, setEmail] = useState("admin@wethaq.eg");
  const [password, setPassword] = useState("wethaq2026");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [errors, setErrors] = useState<{
    fullName?: string;
    companyName?: string;
    email?: string;
    password?: string;
  }>({});

  const fullNameRef = useRef<HTMLInputElement>(null);
  const companyRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const validate = () => {
    const next: typeof errors = {};
    if (isSignup && !fullName.trim()) {
      next.fullName = t("يرجى كتابة اسمك.", "Please enter your name.");
    }
    if (isSignup && !companyName.trim()) {
      next.companyName = t("يرجى كتابة اسم شركتك أو متجرك.", "Please enter your business name.");
    }
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      next.email = t("يرجى إدخال بريد إلكتروني صحيح.", "Please enter a valid email address.");
    }
    if (!password || password.length < 6) {
      next.password = t("كلمة المرور يجب أن تكون 6 أحرف على الأقل.", "Password must be at least 6 characters.");
    }
    setErrors(next);

    if (next.fullName) fullNameRef.current?.focus();
    else if (next.companyName) companyRef.current?.focus();
    else if (next.email) emailRef.current?.focus();
    else if (next.password) passwordRef.current?.focus();

    return Object.keys(next).length === 0;
  };

  const handleApplyProfile = (profile: (typeof QUICK_PROFILES)[number]) => {
    setFullName(isAr ? profile.fullNameAr : profile.fullNameEn);
    setEmail(profile.email);
    setCompanyName(isAr ? profile.companyNameAr : profile.companyNameEn);
    setBranchName(isAr ? profile.branchNameAr : profile.branchNameEn);
    setJobTitle(isAr ? profile.jobTitleAr : profile.jobTitleEn);
    setUserType(profile.userType);
    setPassword("wethaq2026");
    setErrors({});
    setFormError(null);
  };

  const openDemoWorkspace = (profile?: {
    fullName: string;
    email: string;
    companyName: string;
    branchName: string;
    jobTitle: string;
    userType: UserRole;
  }) => {
    startSampleSession(
      profile ?? {
        fullName: isAr ? "طارق المصري" : "Tariq El-Masry",
        email: "demo@wethaq.eg",
        companyName: isAr ? "شركة وثاق للتجارة" : "Wethaq Trading Co.",
        branchName: isAr ? "الفرع الرئيسي" : "Main Branch",
        jobTitle: isAr ? "صاحب العمل" : "Owner",
        userType: "company_admin",
      }
    );
    toast.success(
      t(
        "تم فتح مساحة العمل التجريبية (بيانات عيّنة — ليست حساباً حقيقياً).",
        "Opened demo workspace (sample data — not a real account)."
      )
    );
    navigate("/app");
  };

  const handleInstantDemo = () => {
    openDemoWorkspace();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    setLoading(true);
    setErrors({});
    setFormError(null);

    try {
      if (isSignup) {
        // Backend has no public signup — create an explicitly labeled local demo only.
        const derivedName = fullName.trim() || email.split("@")[0].replace(/[._-]/g, " ");
        const derivedCompany = companyName.trim() || t("شركة وثاق", "Wethaq Business");
        openDemoWorkspace({
          fullName: derivedName,
          email: email.trim(),
          companyName: derivedCompany,
          branchName,
          jobTitle,
          userType,
        });
        return;
      }

      try {
        const data = await login({ email: email.trim(), password });
        if (!data?.access || !data?.refresh) {
          setFormError(
            t(
              "استجابة الخادم ناقصة (لا توجد رموز دخول). لم يتم فتح جلسة تجريبية.",
              "Server response was incomplete (missing tokens). No demo session was started."
            )
          );
          toast.error(t("فشل تسجيل الدخول.", "Sign-in failed."));
          return;
        }
        setTokens(data.access, data.refresh);
        toast.success(t("تم تسجيل الدخول بنجاح.", "Signed in successfully."));
        navigate("/app");
      } catch (err) {
        const message = loginErrorMessage(err, t);
        setFormError(message);
        toast.error(message);
      }
    } finally {
      setLoading(false);
    }
  };

  const BackArrow = isAr ? ArrowRightIcon : ArrowLeftIcon;

  return (
    <div className="auth-split">
      {/* Left Brand Column */}
      <aside className="auth-vault-panel" aria-label={t("مرحباً بك في وثاق", "Welcome to Wethaq")}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px" }}>
          <Link to="/" style={{ textDecoration: "none" }}>
            <WethakLockup height={28} tone="dark" />
          </Link>

          <button
            type="button"
            onClick={toggleLang}
            className="lang-pill"
            style={{ background: "rgba(255,255,255,0.1)", color: "#FFFFFF", borderColor: "rgba(255,255,255,0.22)" }}
          >
            <GlobeIcon size={14} />
            <span>{isAr ? "EN" : "العربية"}</span>
          </button>
        </div>

        <div style={{ maxWidth: "440px", margin: "40px 0" }}>
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "7px",
              padding: "5px 12px",
              borderRadius: "999px",
              background: "rgba(16, 185, 129, 0.16)",
              border: "1px solid rgba(16, 185, 129, 0.3)",
              color: "#6EE7B7",
              fontSize: "12.5px",
              fontWeight: 600,
              marginBottom: "18px",
            }}
          >
            <SparklesIcon size={14} />
            <span>{t("بسيط من أول دقيقة", "Zero-Learning-Curve ERP")}</span>
          </div>

          <h1 style={{ color: "#FFFFFF", fontSize: "clamp(1.75rem, 3vw, 2.35rem)", marginBottom: "14px", lineHeight: 1.2 }}>
            {t("أعمالك كلها في مكان واحد هادئ وواضح.", "Everything your business needs, without the clutter.")}
          </h1>

          <p style={{ color: "#CBD5E1", fontSize: "15.5px", lineHeight: 1.65, marginBottom: "28px" }}>
            {t(
              "تابع الطلبات، المخزون، والفلوس الداخلة والخارجة بلغة يومية واضحة وسرعة استجابة فورية.",
              "Track orders, stock, and Money In / Money Out in plain everyday language with instant keyboard speed."
            )}
          </p>

          <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "12px", color: "#E2E8F0", fontSize: "14.5px" }}>
              <span style={{ width: "32px", height: "32px", borderRadius: "9px", background: "rgba(255,255,255,0.08)", display: "grid", placeItems: "center", color: "#6EE7B7", flexShrink: 0 }}>
                <ShoppingBagIcon size={16} />
              </span>
              <span>{t("إنشاء فواتير البيع والشراء في خطوات موجهة", "Step-by-step sales and purchase creation")}</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "12px", color: "#E2E8F0", fontSize: "14.5px" }}>
              <span style={{ width: "32px", height: "32px", borderRadius: "9px", background: "rgba(255,255,255,0.08)", display: "grid", placeItems: "center", color: "#6EE7B7", flexShrink: 0 }}>
                <BoxIcon size={16} />
              </span>
              <span>{t("مراقبة المخزون بألوان واضحة وتنبيهات تلقائية", "Color-coded stock health with one-click restock")}</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "12px", color: "#E2E8F0", fontSize: "14.5px" }}>
              <span style={{ width: "32px", height: "32px", borderRadius: "9px", background: "rgba(255,255,255,0.08)", display: "grid", placeItems: "center", color: "#6EE7B7", flexShrink: 0 }}>
                <SparklesIcon size={16} />
              </span>
              <span>{t("مساعد ذكاء اصطناعي يجيب عن أسئلتك حول العقود والأرقام", "Ask AI plain questions about contracts and metrics")}</span>
            </div>
          </div>
        </div>

        <Link
          to="/"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            color: "#94A3B8",
            textDecoration: "none",
            fontSize: "13.5px",
            fontWeight: 500,
          }}
        >
          <BackArrow size={15} />
          <span>{t("العودة للصفحة الرئيسية", "Back to home")}</span>
        </Link>
      </aside>

      {/* Right Clean Form Panel */}
      <main className="auth-form-panel">
        <div className="auth-card">
          {/* Explicit Demo CTA — never used as a silent login fallback */}
          <div
            style={{
              padding: "14px 16px",
              borderRadius: "14px",
              background: "var(--wethak-brass-tint)",
              border: "1px solid #FCD34D",
              marginBottom: "22px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "12px",
              flexWrap: "wrap",
            }}
          >
            <div>
              <div style={{ fontWeight: 700, fontSize: "13.5px", color: "var(--wethak-brass-dark)" }}>
                {t("تجربة توضيحية ببيانات عيّنة", "Labeled demo with sample data")}
              </div>
              <div style={{ fontSize: "12px", color: "var(--wethak-brass-dark)", marginTop: "2px", opacity: 0.85 }}>
                {t(
                  "لا يسجّل حساباً على الخادم — مساحة عمل محلية في المتصفح فقط.",
                  "Does not create a server account — browser-local sample workspace only."
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={handleInstantDemo}
              className="btn btn--secondary btn--sm"
              style={{ borderColor: "var(--wethak-brass)", color: "var(--wethak-brass-dark)" }}
            >
              {t("جرّب العرض التوضيحي", "Try Demo")}
            </button>
          </div>

          {/* Mode Switcher */}
          <div className="pill-tabs" style={{ marginBottom: "22px", width: "100%" }}>
            <Link
              to="/login"
              className={`pill-tab ${!isSignup ? "pill-tab--active" : ""}`}
              style={{ flex: 1, textAlign: "center", textDecoration: "none" }}
            >
              {t("تسجيل الدخول", "Sign In")}
            </Link>
            <Link
              to="/signup"
              className={`pill-tab ${isSignup ? "pill-tab--active" : ""}`}
              style={{ flex: 1, textAlign: "center", textDecoration: "none" }}
            >
              {t("تجربة محلية", "Local Demo Setup")}
            </Link>
          </div>

          <h2 style={{ fontSize: "22px", marginBottom: "6px" }}>
            {isSignup
              ? t("جهّز مساحة عمل تجريبية", "Set up a demo workspace")
              : t("مرحباً بعودتك", "Welcome back")}
          </h2>
          <p style={{ color: "var(--wethak-muted)", fontSize: "13.5px", marginBottom: "18px" }}>
            {isSignup
              ? t(
                  "لا يوجد تسجيل عام على الخادم. هذا النموذج يفتح مساحة عيّنة محلية بوضوح.",
                  "There is no public server signup. This form opens an explicitly labeled local sample workspace."
                )
              : t(
                  "سجّل الدخول بحسابك الحقيقي على الواجهة الخلفية. الفشل لا يفتح جلسة تجريبية تلقائياً.",
                  "Sign in with a real API account. Failures do not silently open a demo session."
                )}
          </p>

          {/* Ready Profile Fill Buttons — login = API credentials fill; signup = demo profile */}
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "18px" }}>
            {QUICK_PROFILES.map((profile, i) => (
              <button
                key={profile.email}
                type="button"
                onClick={() => handleApplyProfile(profile)}
                className="btn btn--secondary btn--sm"
                style={{ fontSize: "12px" }}
              >
                {i === 0 ? <BuildingIcon size={14} /> : <UsersIcon size={14} />}
                <span>{isAr ? profile.labelAr : profile.labelEn}</span>
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "14px" }} noValidate>
            {isSignup && (
              <>
                <div className="field-group">
                  <label htmlFor="auth-fullname" className="field-label">
                    {t("الاسم الكامل", "Your Name")}
                  </label>
                  <input
                    id="auth-fullname"
                    ref={fullNameRef}
                    type="text"
                    className={`field-input ${errors.fullName ? "field-input--error" : ""}`}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder={t("مثال: طارق المصري", "e.g. Tariq El-Masry")}
                  />
                  {errors.fullName && <span className="field-error">{errors.fullName}</span>}
                </div>

                <div className="field-group">
                  <label htmlFor="auth-company" className="field-label">
                    {t("اسم المتجر أو الشركة", "Business Name")}
                  </label>
                  <input
                    id="auth-company"
                    ref={companyRef}
                    type="text"
                    className={`field-input ${errors.companyName ? "field-input--error" : ""}`}
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder={t("مثال: شركة النيل للتجارة", "e.g. Nile Trading Co.")}
                  />
                  {errors.companyName && <span className="field-error">{errors.companyName}</span>}
                </div>
              </>
            )}

            <div className="field-group">
              <label htmlFor="auth-email" className="field-label">
                {t("البريد الإلكتروني", "Email")}
              </label>
              <input
                id="auth-email"
                ref={emailRef}
                type="email"
                className={`field-input ${errors.email ? "field-input--error" : ""}`}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@company.com"
                autoComplete="username"
              />
              {errors.email && <span className="field-error">{errors.email}</span>}
            </div>

            <div className="field-group">
              <label htmlFor="auth-password" className="field-label">
                {t("كلمة المرور", "Password")}
              </label>
              <div style={{ display: "flex", gap: "8px" }}>
                <input
                  id="auth-password"
                  ref={passwordRef}
                  type={showPassword ? "text" : "password"}
                  className={`field-input ${errors.password ? "field-input--error" : ""}`}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={isSignup ? "new-password" : "current-password"}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  className="btn btn--secondary btn--sm"
                  style={{ flexShrink: 0 }}
                >
                  {showPassword ? t("إخفاء", "Hide") : t("إظهار", "Show")}
                </button>
              </div>
              {errors.password && <span className="field-error">{errors.password}</span>}
            </div>

            {formError && (
              <div
                role="alert"
                style={{
                  padding: "12px 14px",
                  borderRadius: "12px",
                  background: "#FEF2F2",
                  border: "1px solid #FECACA",
                  color: "var(--wethak-danger)",
                  fontSize: "13px",
                  lineHeight: 1.5,
                }}
              >
                {formError}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="btn btn--primary btn--lg"
              style={{ marginTop: "6px", width: "100%" }}
            >
              {loading
                ? t("جارٍ الدخول…", "Signing in…")
                : isSignup
                  ? t("فتح مساحة تجريبية محلية", "Open Local Demo Workspace")
                  : t("تسجيل الدخول", "Sign In")}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
